
from datetime import datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel, Field


class ChatRequest(BaseModel):
    question: str = Field(min_length=1, max_length=20000)
    conversation_id: UUID | None = None
    top_k: int | None = Field(default=None, ge=1, le=30)


class ConversationResponse(BaseModel):
    id: UUID
    title: str
    created_at: datetime
    updated_at: datetime


class MessageResponse(BaseModel):
    id: UUID
    conversation_id: UUID
    role: str
    content: str
    sources: list[dict[str, Any]] = []
    created_at: datetime


class ConversationDetail(BaseModel):
    conversation: ConversationResponse
    messages: list[MessageResponse]
