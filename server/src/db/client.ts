import { PrismaClient } from "@prisma/client";

// Single Prisma instance for the whole process. Reused across REST, MCP and the
// Genie agent so every entry point shares one connection pool.
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "production" ? ["error"] : ["error", "warn"],
  });

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
