
from __future__ import annotations

import logging
from concurrent.futures import ThreadPoolExecutor
from threading import RLock
from typing import Any
from uuid import UUID

from app.core.config import settings
from app.rag.embeddings import OpenAIEmbeddingService
from app.rag.ingestion import keyword_index
from app.rag.query_expansion import expand_query
from app.rag.vector_store import (
    get_all_chunks,
    search_similar_chunks,
)
from app.rag.prompt_builder import is_relevant

logger = logging.getLogger(__name__)

RRF_K = 60

_reranker = None
_reranker_lock = RLock()
_index_build_lock = RLock()


def get_reranker():
    """Load and cache the CrossEncoder model only when required."""

    global _reranker

    if not settings.rerank_enabled:
        return None

    with _reranker_lock:
        if _reranker is None:
            from sentence_transformers import CrossEncoder

            logger.info("Loading CrossEncoder: %s", settings.rerank_model)

            _reranker = CrossEncoder(
                settings.rerank_model,
                device="cpu",
            )

    return _reranker


def ensure_keyword_index(user_id: UUID) -> None:
    """Build a user's BM25 index if it is not available."""

    user_key = str(user_id)

    if keyword_index.has_user_index(user_key):
        return

    with _index_build_lock:
        if keyword_index.has_user_index(user_key):
            return

        chunks = get_all_chunks(user_id=user_id)

        keyword_index.build(
            user_id=user_key,
            documents=chunks,
        )

        logger.info(
            "Built BM25 index for user %s with %d chunks",
            user_key,
            len(chunks),
        )


def _chunk_key(hit: dict[str, Any]) -> str:
    """Generate a stable identifier for a retrieved chunk."""

    metadata = hit.get("metadata", {})

    document_id = metadata.get("document_id")
    page = metadata.get("page")
    chunk_index = metadata.get("chunk_index")

    if document_id is not None:
        return f"{document_id}:p{page}:c{chunk_index}"

    return hit["text"]


def reciprocal_rank_fusion(
    result_lists: list[list[dict[str, Any]]],
    k: int = RRF_K,
) -> list[dict[str, Any]]:
    """Combine multiple ranked result lists using RRF."""

    fused: dict[str, dict[str, Any]] = {}

    for results in result_lists:
        seen_in_list = set()

        for rank, hit in enumerate(results, start=1):
            key = _chunk_key(hit)

            if key in seen_in_list:
                continue

            seen_in_list.add(key)

            if key not in fused:
                fused[key] = {
                    **hit,
                    "rrf_score": 0.0,
                    "retrieval_sources": [],
                }

            fused[key]["rrf_score"] += 1.0 / (k + rank)

            for method in hit.get("retrieval_sources", []):
                if method not in fused[key]["retrieval_sources"]:
                    fused[key]["retrieval_sources"].append(method)

    return sorted(
        fused.values(),
        key=lambda item: item["rrf_score"],
        reverse=True,
    )


def rerank_results(
    query: str,
    hits: list[dict[str, Any]],
    top_k: int,
) -> list[dict[str, Any]]:
    """Rerank candidates using CrossEncoder."""

    if not hits:
        return []

    reranker = get_reranker()

    if reranker is None:
        return hits[:top_k]

    pairs = [(query, hit["text"]) for hit in hits]
    scores = reranker.predict(pairs)

    for hit, score in zip(hits, scores):
        hit["rerank_score"] = float(score)

    return sorted(
        hits,
        key=lambda item: item["rerank_score"],
        reverse=True,
    )[:top_k]


class HybridRetriever:
    """Multi-query hybrid retrieval using vector search, BM25 and RRF."""

    def __init__(self) -> None:
        self.embedding_service = OpenAIEmbeddingService()

    def _retrieve_single_query(
        self,
        query: str,
        user_id: UUID,
        candidate_k: int,
        sources: set[str] | None,
        filters: dict[str, Any] | None,
        methods: set[str],
    ) -> list[list[dict[str, Any]]]:
        """Retrieve vector and/or BM25 results for one query."""

        result_lists = []

        if "Vector" in methods or "RRF" in methods:
            query_embedding = self.embedding_service.embed_query(query)

            vector_results = search_similar_chunks(
                query_embedding=query_embedding,
                user_id=user_id,
                top_k=candidate_k,
                filters=filters,
                sources=sources,
            )

            result_lists.append(vector_results)

        if "BM25" in methods or "RRF" in methods:
            bm25_results = keyword_index.search(
                user_id=str(user_id),
                query=query,
                k=candidate_k,
                sources=sources,
                filters=filters,
            )

            for hit in bm25_results:
                hit["retrieval_sources"] = ["BM25"]

            result_lists.append(bm25_results)

        return result_lists
    def is_relevant(
        self,
        hits: list[dict[str, Any]],
    ) -> bool:
        """Check whether retrieved chunks contain relevant evidence."""

        return is_relevant(
            hits=hits,
            min_relevance_score=settings.min_relevance_score,
        )

    def search(
        self,
        query: str,
        user_id: UUID,
        top_k: int | None = None,
        sources: set[str] | None = None,
        filters: dict[str, Any] | None = None,
        methods: set[str] | None = None,
    ) -> list[dict[str, Any]]:
        """Expand a question and retrieve relevant user-scoped chunks."""

        if not query or not query.strip():
            raise ValueError("Search query cannot be empty.")

        if not user_id:
            raise ValueError("user_id is required.")

        final_k = top_k or settings.top_k
        candidate_k = max(settings.retrieve_candidates, final_k)

        selected_methods = set(methods) if methods else {
            "BM25",
            "RRF",
            "CrossEncoder",
        }

        # CrossEncoder reranks retrieved candidates; it cannot retrieve
        # candidates by itself. Use hybrid retrieval when no retriever is selected.
        retrieval_methods = {"BM25", "Vector", "RRF"}

        if "CrossEncoder" in selected_methods and not (
            selected_methods & retrieval_methods
        ):
            selected_methods.add("RRF")

        allowed_methods = {
            "BM25",
            "Vector",
            "RRF",
            "CrossEncoder",
        }

        unknown_methods = selected_methods - allowed_methods

        if unknown_methods:
            raise ValueError(
                f"Unsupported retrieval methods: {unknown_methods}"
            )
        retrieval_methods = {"BM25", "Vector", "RRF"}

        if "CrossEncoder" in selected_methods and not (
            selected_methods & retrieval_methods
        ):
            selected_methods.add("RRF")
        ensure_keyword_index(user_id)

        # Generate original and alternative search queries.
        queries = [query.strip()]

        if settings.query_expansion_mode.lower() != "disabled":
            expanded_queries = expand_query(
                question=query,
                count=settings.query_expansion_count,
            )

            queries = list(dict.fromkeys(
                item.strip()
                for item in expanded_queries
                if item and item.strip()
            ))

        logger.info(
            "Executing hybrid retrieval with %d queries for user %s",
            len(queries),
            user_id,
        )

        # Run retrieval for each query concurrently.
        all_result_lists = []

        with ThreadPoolExecutor(
            max_workers=min(4, len(queries))
        ) as executor:
            futures = [
                executor.submit(
                    self._retrieve_single_query,
                    search_query,
                    user_id,
                    candidate_k,
                    sources,
                    filters,
                    selected_methods,
                )
                for search_query in queries
            ]

            for future in futures:
                all_result_lists.extend(future.result())

        # Merge results from all queries and retrieval methods.
        if "RRF" in selected_methods or len(queries) > 1:
            candidates = reciprocal_rank_fusion(all_result_lists)

        elif all_result_lists:
            candidates = all_result_lists[0]

        else:
            candidates = []

        # Apply CrossEncoder reranking if requested.
        if (
            "CrossEncoder" in selected_methods
            and settings.rerank_enabled
        ):
            return rerank_results(
                query=query,
                hits=candidates,
                top_k=final_k,
            )

        return candidates[:final_k]
