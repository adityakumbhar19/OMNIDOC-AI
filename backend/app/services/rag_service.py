
"""Coordinates retrieval, relevance checking and answer generation."""

from __future__ import annotations

import logging
from collections.abc import Iterator
from typing import Any
from uuid import UUID

from app.rag.hybrid_retrieval import HybridRetriever
from app.rag.prompt_builder import (
    NO_RELEVANT_DOCUMENTS,
    build_prompt,
)
from app.services.llm_provider import get_provider

logger = logging.getLogger(__name__)


class RAGService:
    def __init__(self) -> None:
        self.retriever = HybridRetriever()
        self.provider = get_provider()

    def retrieve_context(
        self,
        question: str,
        user_id: UUID,
        top_k: int | None = None,
        sources: set[str] | None = None,
        filters: dict[str, Any] | None = None,
    ) -> list[dict[str, Any]]:
        """Retrieve and validate evidence for one user's question."""

        hits = self.retriever.search(
            query=question,
            user_id=user_id,
            top_k=top_k,
            sources=sources,
            filters=filters,
        )

        if not self.retriever.is_relevant(hits):
            logger.info(
                "No relevant evidence found for user %s.",
                user_id,
            )
            return []

        return hits

    @staticmethod
    def build_sources(
        hits: list[dict[str, Any]],
    ) -> list[dict[str, Any]]:
        """Return deduplicated source references for the frontend."""

        sources = []
        seen = set()

        for hit in hits:
            metadata = hit.get("metadata") or {}

            source = hit.get("source") or metadata.get("source")
            page = hit.get("page") or metadata.get("page")
            document_id = metadata.get("document_id")

            key = (document_id, source, page)

            if key in seen:
                continue

            seen.add(key)

            sources.append({
                "document_id": str(document_id) if document_id else None,
                "source": source,
                "page": page,
            })

        return sources

    # def stream_answer(
    #     self,
    #     question: str,
    #     user_id: UUID,
    #     top_k: int | None = None,
    #     sources: set[str] | None = None,
    #     filters: dict[str, Any] | None = None,
    # ) -> Iterator[str]:
    #     """Retrieve evidence and stream the generated answer."""

    #     if not question or not question.strip():
    #         raise ValueError("Question cannot be empty.")

    #     hits = self.retrieve_context(
    #         question=question,
    #         user_id=user_id,
    #         top_k=top_k,
    #         sources=sources,
    #         filters=filters,
    #     )

    #     if not hits:
    #         yield NO_RELEVANT_DOCUMENTS
    #         return

    #     prompt = build_prompt(
    #         question=question,
    #         hits=hits,
    #     )

    #     yield from self.provider.stream(prompt)
    def prepare_answer(
        self,
        question: str,
        user_id: UUID,
        top_k: int | None = None,
        sources: set[str] | None = None,
        filters: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        """Prepare evidence, prompt and citations before generation."""

        hits = self.retrieve_context(
            question=question,
            user_id=user_id,
            top_k=top_k,
            sources=sources,
            filters=filters,
        )

        if not hits:
            return {
                "has_context": False,
                "prompt": None,
                "sources": [],
                "hits": [],
            }

        return {
            "has_context": True,
            "prompt": build_prompt(question=question, hits=hits),
            "sources": self.build_sources(hits),
            "hits": hits,
        }


    def stream_prompt(self, prompt: str) -> Iterator[str]:
            """Stream answer tokens for a prepared prompt."""

            yield from self.provider.stream(prompt)
