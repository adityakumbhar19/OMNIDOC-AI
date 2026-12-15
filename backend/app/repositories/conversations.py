
from uuid import UUID, uuid4

from psycopg import Connection
from psycopg.types.json import Jsonb

def create_conversation(
    connection: Connection,
    user_id: UUID,
    title: str = "New conversation",
) -> dict:
    conversation_id = uuid4()

    row = connection.execute(
        """
        INSERT INTO conversations (id, user_id, title)
        VALUES (%s, %s, %s)
        RETURNING id, title, created_at, updated_at
        """,
        (conversation_id, user_id, title[:200]),
    ).fetchone()

    return {
        "id": row[0],
        "title": row[1],
        "created_at": row[2],
        "updated_at": row[3],
    }


def get_conversation(
    connection: Connection,
    conversation_id: UUID,
    user_id: UUID,
) -> dict | None:
    row = connection.execute(
        """
        SELECT id, title, created_at, updated_at
        FROM conversations
        WHERE id = %s AND user_id = %s
        """,
        (conversation_id, user_id),
    ).fetchone()

    if row is None:
        return None

    return {
        "id": row[0],
        "title": row[1],
        "created_at": row[2],
        "updated_at": row[3],
    }


def list_conversations(
    connection: Connection,
    user_id: UUID,
) -> list[dict]:
    rows = connection.execute(
        """
        SELECT id, title, created_at, updated_at
        FROM conversations
        WHERE user_id = %s
        ORDER BY updated_at DESC
        """,
        (user_id,),
    ).fetchall()

    return [
        {
            "id": row[0],
            "title": row[1],
            "created_at": row[2],
            "updated_at": row[3],
        }
        for row in rows
    ]


def add_message(
    connection: Connection,
    conversation_id: UUID,
    user_id: UUID,
    role: str,
    content: str,
    sources: list[dict] | None = None,
) -> dict:
    if role not in {"user", "assistant"}:
        raise ValueError("Invalid message role.")

    row = connection.execute(
        """
        INSERT INTO conversation_messages (
            id, conversation_id, user_id, role, content, sources
        )
        VALUES (%s, %s, %s, %s, %s, %s)
        RETURNING
            id, conversation_id, role, content, sources, created_at
        """,
        (
            uuid4(),
            conversation_id,
            user_id,
            role,
            content,
            Jsonb(sources or []),
        ),
    ).fetchone()

    connection.execute(
        """
        UPDATE conversations
        SET updated_at = CURRENT_TIMESTAMP,
            title = CASE
                WHEN title = 'New conversation' AND %s = 'user'
                THEN LEFT(%s, 200)
                ELSE title
            END
        WHERE id = %s AND user_id = %s
        """,
        (role, content, conversation_id, user_id),
    )

    return {
        "id": row[0],
        "conversation_id": row[1],
        "role": row[2],
        "content": row[3],
        "sources": row[4] or [],
        "created_at": row[5],
    }


def list_messages(
    connection: Connection,
    conversation_id: UUID,
    user_id: UUID,
) -> list[dict]:
    rows = connection.execute(
        """
        SELECT
            id, conversation_id, role, content, sources, created_at
        FROM conversation_messages
        WHERE conversation_id = %s AND user_id = %s
        ORDER BY created_at ASC, id ASC
        """,
        (conversation_id, user_id),
    ).fetchall()

    return [
        {
            "id": row[0],
            "conversation_id": row[1],
            "role": row[2],
            "content": row[3],
            "sources": row[4] or [],
            "created_at": row[5],
        }
        for row in rows
    ]


def delete_conversation(
    connection: Connection,
    conversation_id: UUID,
    user_id: UUID,
) -> bool:
    row = connection.execute(
        """
        DELETE FROM conversations
        WHERE id = %s AND user_id = %s
        RETURNING id
        """,
        (conversation_id, user_id),
    ).fetchone()

    return row is not None
