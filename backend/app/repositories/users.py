from uuid import uuid4

import psycopg
from psycopg import Connection


def get_user_by_email(
    connection: Connection,
    email: str,
) -> dict | None:
    """Find a user by email address."""

    row = connection.execute(
        """
        SELECT
            id::text,
            full_name,
            email,
            hashed_password,
            is_active,
            created_at
        FROM users
        WHERE LOWER(TRIM(email)) = %s
        """,
        (email.strip().lower(),),
    ).fetchone()

    if row is None:
        return None

    return {
        "id": row[0],
        "full_name": row[1],
        "email": row[2],
        "hashed_password": row[3],
        "is_active": row[4],
        "created_at": row[5],
    }


def get_user_by_id(
    connection: Connection,
    user_id: str,
) -> dict | None:
    """Find a user by their UUID."""

    row = connection.execute(
        """
        SELECT
            id::text,
            full_name,
            email,
            hashed_password,
            is_active,
            created_at
        FROM users
        WHERE id = %s
        """,
        (user_id,),
    ).fetchone()

    if row is None:
        return None

    return {
        "id": row[0],
        "full_name": row[1],
        "email": row[2],
        "hashed_password": row[3],
        "is_active": row[4],
        "created_at": row[5],
    }


def create_user(
    connection: Connection,
    full_name: str,
    email: str,
    hashed_password: str,
) -> dict:
    """Insert a new user and return the created user record."""

    user_id = str(uuid4())
    normalized_email = email.strip().lower()

    row = connection.execute(
        """
        INSERT INTO users (
            id,
            full_name,
            email,
            hashed_password
        )
        VALUES (%s, %s, %s, %s)
        RETURNING
            id::text,
            full_name,
            email,
            hashed_password,
            is_active,
            created_at
        """,
        (
            user_id,
            full_name.strip(),
            normalized_email,
            hashed_password,
        ),
    ).fetchone()

    return {
        "id": row[0],
        "full_name": row[1],
        "email": row[2],
        "hashed_password": row[3],
        "is_active": row[4],
        "created_at": row[5],
    }