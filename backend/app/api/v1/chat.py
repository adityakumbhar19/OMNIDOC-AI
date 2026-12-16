"""Conversation management and streaming RAG chat endpoints."""

from __future__ import annotations

import json
import logging
from collections.abc import Iterator
from uuid import UUID

import psycopg
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import StreamingResponse
from psycopg import Connection

from app.core.config import settings
from app.core.dependencies import get_current_user
from app.db.session import get_db
from app.repositories.conversations import (
    add_message,
    create_conversation,
    delete_conversation,
    get_conversation,
    list_conversations,
    list_messages,
)
from app.schemas.chat import ChatRequest
from app.services.rag_service import RAGService
from app.rag.prompt_builder import NO_RELEVANT_DOCUMENTS

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/chat", tags=["Chat"])


def _sse(event: str, data: dict) -> str:
    return (
        f"event: {event}\n"
        f"data: {json.dumps(data, default=str)}\n\n"
    )


@router.post("/stream")
def stream_chat(
    payload: ChatRequest,
    connection: Connection = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    """Create or continue a conversation and stream its RAG answer."""

    user_id = UUID(str(current_user["id"]))
    question = payload.question.strip()

    if not question:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Question cannot be empty.",
        )

    if payload.conversation_id:
        conversation = get_conversation(
            connection,
            payload.conversation_id,
            user_id,
        )

        if conversation is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Conversation not found.",
            )
    else:
        conversation = create_conversation(
            connection,
            user_id,
            title="New conversation",
        )

    conversation_id = UUID(str(conversation["id"]))

    add_message(
        connection=connection,
        conversation_id=conversation_id,
        user_id=user_id,
        role="user",
        content=question,
    )

    # Commit before starting the response stream.
    connection.commit()

    try:
        rag_service = RAGService()

        prepared = rag_service.prepare_answer(
            question=question,
            user_id=user_id,
            top_k=payload.top_k,
        )

    except Exception as exc:
        logger.exception("Could not prepare RAG answer.")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Unable to prepare an answer. Please try again.",
        ) from exc

    def generate() -> Iterator[str]:
        answer_parts: list[str] = []

        yield _sse(
            "meta",
            {
                "conversation_id": str(conversation_id),
                "sources": prepared["sources"],
            },
        )

        try:
            if not prepared["has_context"]:
                answer_parts.append(NO_RELEVANT_DOCUMENTS)
                yield _sse(
                    "token",
                    {"content": NO_RELEVANT_DOCUMENTS},
                )
            else:
                for piece in rag_service.stream_prompt(
                    prepared["prompt"]
                ):
                    answer_parts.append(piece)
                    yield _sse(
                        "token",
                        {"content": piece},
                    )
            # print(answer_parts)
            #answer = "".join(answer_parts).strip() 
            answer = "".join(answer_parts).strip()
            # print("Returned by LLM ", answer)

            if not answer:
                logger.error(
                    "LLM completed without generating content. "
                    "Conversation ID: %s",
                    conversation_id,
                )

                yield _sse(
                    "error",
                    {
                        "detail": (
                            "The AI model returned an empty response. "
                            "Please try again."
                        )
                    },
                )
                return

            with psycopg.connect(
                settings.database_url,
                connect_timeout=5,
            ) as save_connection:
                saved_message = add_message(
                    connection=save_connection,
                    conversation_id=conversation_id,
                    user_id=user_id,
                    role="assistant",
                    content=answer,
                    sources=prepared["sources"],
                )
                save_connection.commit()

            yield _sse(
                "done",
                {
                    "message_id": saved_message["id"],
                    "conversation_id": str(conversation_id),
                },
            )

            # with psycopg.connect(
            #     settings.database_url,
            #     connect_timeout=5,
            # ) as save_connection:
            #     saved_message = add_message(
            #         connection=save_connection,
            #         conversation_id=conversation_id,
            #         user_id=user_id,
            #         role="assistant",
            #         content=answer or "No answer was generated.",
            #         sources=prepared["sources"],
            #     )
            #     save_connection.commit()

            # yield _sse(
            #     "done",
            #     {
            #         "message_id": saved_message["id"],
            #         "conversation_id": str(conversation_id),
            #     },
            # )

        except Exception:
            logger.exception("Streaming answer failed.")
            yield _sse(
                "error",
                {"detail": "Answer generation failed."},
            )

    return StreamingResponse(
        generate(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
            "Connection": "keep-alive",
        },
    )


@router.get("/conversations")
def get_conversations(
    connection: Connection = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    """List conversations belonging to the authenticated user."""

    return list_conversations(
        connection,
        UUID(str(current_user["id"])),
    )


@router.get("/conversations/{conversation_id}")
def get_conversation_history(
    conversation_id: UUID,
    connection: Connection = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    """Return a conversation and its messages."""

    user_id = UUID(str(current_user["id"]))

    conversation = get_conversation(
        connection,
        conversation_id,
        user_id,
    )

    if conversation is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Conversation not found.",
        )

    return {
        "conversation": conversation,
        "messages": list_messages(
            connection,
            conversation_id,
            user_id,
        ),
    }


@router.delete(
    "/conversations/{conversation_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def remove_conversation(
    conversation_id: UUID,
    connection: Connection = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    """Delete a user's conversation and its messages."""

    deleted = delete_conversation(
        connection,
        conversation_id,
        UUID(str(current_user["id"])),
    )

    if not deleted:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Conversation not found.",
        )

    return None
