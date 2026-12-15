
from functools import lru_cache

from openai import OpenAI

from app.core.config import settings


@lru_cache(maxsize=1)
def get_openai_client() -> OpenAI:
    """Create and reuse an OpenRouter-compatible client."""

    if not settings.openai_api_key:
        raise RuntimeError(
            "Embedding API key is missing. "
            "Configure OPENAI_API_KEY in the backend .env file."
        )

    return OpenAI(
        api_key=settings.openai_api_key,
        base_url="https://openrouter.ai/api/v1",
    )


class OpenAIEmbeddingService:
    """Generate embeddings through OpenRouter."""

    def __init__(self) -> None:
        if settings.embedding_provider != "openai":
            raise ValueError(
                "This embedding service requires "
                "EMBEDDING_PROVIDER=openai."
            )

        if settings.embedding_batch_size <= 0:
            raise ValueError("Embedding batch size must be positive.")

        self.model = settings.openai_embedding_model
        self.batch_size = settings.embedding_batch_size
        self.dimensions = 1536

    def embed_texts(self, texts: list[str]) -> list[list[float]]:
        """Generate embeddings for multiple document chunks."""

        if not texts:
            return []

        client = get_openai_client()
        all_embeddings: list[list[float]] = []

        for start in range(0, len(texts), self.batch_size):
            batch = texts[start:start + self.batch_size]

            response = client.embeddings.create(
                model=self.model,
                input=batch,
                dimensions=self.dimensions,
            )

            ordered_data = sorted(
                response.data,
                key=lambda item: item.index,
            )

            batch_embeddings = [
                item.embedding for item in ordered_data
            ]

            if len(batch_embeddings) != len(batch):
                raise RuntimeError(
                    "Embedding response count does not match input count."
                )

            for embedding in batch_embeddings:
                if len(embedding) != self.dimensions:
                    raise RuntimeError(
                        f"Expected {self.dimensions} embedding dimensions, "
                        f"received {len(embedding)}."
                    )

            all_embeddings.extend(batch_embeddings)

        return all_embeddings

    def embed_query(self, query: str) -> list[float]:
        """Generate an embedding for a user's search query."""

        if not query.strip():
            raise ValueError("Query cannot be empty.")

        return self.embed_texts([query])[0]
