
"""Answer-model providers with a shared streaming interface."""

from __future__ import annotations

import json
import logging
from abc import ABC, abstractmethod
from collections.abc import Iterator
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from app.core.config import settings

logger = logging.getLogger(__name__)


class ModelProvider(ABC):
    """Common contract for streaming answer providers."""

    @abstractmethod
    def stream(self, prompt: str) -> Iterator[str]:
        raise NotImplementedError


class OpenAICompatibleProvider(ModelProvider):
    """Streaming client for OpenAI-compatible chat completion APIs."""

    def stream(self, prompt: str) -> Iterator[str]:
        if not settings.hosted_base_url:
            raise RuntimeError("HOSTED_BASE_URL is missing.")

        if not settings.hosted_api_key:
            raise RuntimeError("HOSTED_API_KEY is missing.")

        if not settings.hosted_model:
            raise RuntimeError("HOSTED_MODEL is missing.")

        payload = {
            "model": settings.hosted_model,
            "messages": [{"role": "user", "content": prompt}],
            "temperature": settings.temperature,
            "max_tokens": settings.max_new_tokens,
            "stream": True,
        }

        request = Request(
            url=(
                settings.hosted_base_url.rstrip("/")
                + "/chat/completions"
            ),
            data=json.dumps(payload).encode("utf-8"),
            headers={
                "Authorization": f"Bearer {settings.hosted_api_key}",
                "Content-Type": "application/json",
                "Accept": "text/event-stream",
                "HTTP-Referer": "http://localhost:5173",
                "X-Title": "DocInsight AI",
            },
            method="POST",
        )

        try:
            with urlopen(
                request,
                timeout=settings.hosted_timeout_seconds,
            ) as response:

                for raw_line in response:
                    line = raw_line.decode(
                        "utf-8",
                        errors="replace",
                    ).strip()

                    if not line.startswith("data:"):
                        continue

                    data = line[5:].strip()

                    if data == "[DONE]":
                        break

                    try:
                        event = json.loads(data)
                        # OpenAI-compatible providers can send errors inside SSE events.
                        if event.get("error"):
                            error = event["error"]

                            if isinstance(error, dict):
                                message = error.get("message", "Unknown provider error.")
                            else:
                                message = str(error)

                            raise RuntimeError(
                                f"OpenRouter streaming error: {message}"
                            )

                        choices = event.get("choices", [])

                        if not choices:
                            continue

                        piece = (
                            choices[0]
                            .get("delta", {})
                            .get("content", "")
                        )

                    except (ValueError, TypeError, IndexError):
                        logger.warning(
                            "Ignoring malformed streaming event."
                        )
                        continue

                    if isinstance(piece, str) and piece:
                        yield piece

        except HTTPError as exc:
            error_body = exc.read().decode(
                "utf-8",
                errors="replace",
            )
            logger.exception("Hosted model returned HTTP %s.", exc.code)
            raise RuntimeError(
                f"Hosted model request failed ({exc.code}): "
                f"{error_body[:500]}"
            ) from exc

        except URLError as exc:
            logger.exception("Could not connect to hosted model.")
            raise RuntimeError(
                "Could not connect to the hosted answer model."
            ) from exc


_provider: ModelProvider | None = None


def get_provider() -> ModelProvider:
    """Return the configured provider instance."""

    global _provider

    if _provider is None:
        if settings.model_provider == "hosted":
            _provider = OpenAICompatibleProvider()

        elif settings.model_provider == "local":
            raise NotImplementedError(
                "The local provider has not yet been migrated "
                "to the backend."
            )

        else:
            raise ValueError(
                f"Unsupported model provider: {settings.model_provider}"
            )

    return _provider
