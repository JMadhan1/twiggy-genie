// Unit tests never touch a database, so a fresh clone can run them without .env.
process.env.DATABASE_URL ??= "postgresql://unused:unused@localhost:5432/unused";
