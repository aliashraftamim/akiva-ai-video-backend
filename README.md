# AI Video Directory — Backend

Backend API for an AI video tools directory: catalog data, media handling and admin-ready REST endpoints.

## Features

- Express API with structured app modules
- PostgreSQL via Prisma ORM with migrations and seed scripts
- JWT auth (bcrypt password hashing)
- S3 media storage, image processing with Sharp, file uploads with Multer
- security hardening: Helmet, CORS, rate limiting, Zod validation
- email via Nodemailer
- Vitest unit + integration tests

## Tech Stack

- TypeScript
- Express
- PostgreSQL
- Prisma
- AWS S3
- Zod
- Vitest

## Getting Started

```bash
npm install
cp .env.example .env   # fill in your own values
npm run db:generate
npm run db:migrate
npm run dev
```

## Project Structure

```text
src/
  app/        # API modules
  scripts/    # seed / utility scripts
  server.ts   # entry point
prisma/       # schema, migrations, seeds
tests/        # unit + integration tests
```
