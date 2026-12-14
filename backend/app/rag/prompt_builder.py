
from typing import Any


PROMPT = """Answer the question completely using ONLY the context below.
Use every relevant value, table row, formula, and worked-example step present
in the context. For calculation questions, show the inputs, formula,
substitution, intermediate steps, units, and final result. Do not stop after
an outline or introduction. If a required value is missing from the context,
say exactly which value is missing instead of inventing it.
Cite sources like (file.pdf, p.3) after each claim.

Context:
{context}

Question: {question}"""


CONTINUATION_PROMPT = """Continue the incomplete answer below using ONLY the context.
Do not repeat any text already written. Finish every remaining calculation step,
include the final result with units, and cite the source pages. If the context
does not contain a required value, state that clearly.

Question: {question}

Incomplete answer:
{partial}

Context:
{context}"""


NO_RELEVANT_DOCUMENTS = (
    "I don't know based on the uploaded documents. "
    "This question does not appear to be related to them."
)


def _build_context(hits: list[dict[str, Any]]) -> str:
    """Format retrieved chunks with their source and page information."""

    context_parts = []

    for hit in hits:
        metadata = hit.get("metadata") or {}

        source = hit.get("source") or metadata.get("source", "unknown")
        page = hit.get("page") or metadata.get("page", "?")
        text = hit.get("text", "")

        if not text:
            continue

        context_parts.append(
            f"[{source} p.{page}]\n{text}"
        )

    return "\n\n".join(context_parts)


# def is_relevant(hits, min_relevance_score: float = 0.45) -> bool:
#     for hit in hits:
#         # Semantic similarity is the preferred relevance signal.
#         score = hit.get("relevance_score")

#         if score is None:
#             score = hit.get("semantic_score")

#         if score is not None and score >= min_relevance_score:
#             return True

#         # A positive BM25 match is a retrieval signal, but its raw
#         # score is not comparable to the 0.45 semantic threshold.

#     return False

def is_relevant(
    hits: list[dict[str, Any]],
    min_relevance_score: float = 0.45,
) -> bool:
    for hit in hits:
        score = hit.get("relevance_score")

        if score is None:
            score = hit.get("semantic_score")

        # Semantic similarity uses the configured threshold.
        if score is not None and score >= min_relevance_score:
            return True

        # BM25 is a separate lexical signal. A positive BM25
        # score indicates a matching lexical result, not a
        # semantic score of 0.45.
        retrieval_sources = hit.get("retrieval_sources", [])

        if "BM25" in retrieval_sources and hit.get("score", 0) > 0:
            return True

    return False



def build_prompt(
    question: str,
    hits: list[dict[str, Any]],
) -> str:
    """Build the initial RAG answer-generation prompt."""

    context = _build_context(hits)

    return PROMPT.format(
        context=context,
        question=question,
    )


def build_continuation_prompt(
    question: str,
    hits: list[dict[str, Any]],
    partial: str,
) -> str:
    """Build a prompt to continue an incomplete answer."""

    context = _build_context(hits)

    return CONTINUATION_PROMPT.format(
        question=question,
        partial=partial,
        context=context,
    )


def needs_continuation(answer: str) -> bool:
    """Detect obvious generation cutoffs."""

    text = (answer or "").strip()

    if not text:
        return True

    return bool(
        text.endswith((":", "-", "—", ",", ";"))
        or text.casefold().endswith(
            ("step 1", "step 2", "formula", "where")
        )
    )
