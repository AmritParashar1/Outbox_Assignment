import { PrismaClient } from "@prisma/client";
import { config } from "../config";

declare global {
  // eslint-disable-next-line no-var
  var __prisma__: PrismaClient | undefined;
}

export const prisma =
  global.__prisma__ ??
  new PrismaClient({
    log: config.env === "development" ? ["warn", "error"] : ["error"],
  });

if (config.env !== "production") {
  global.__prisma__ = prisma;
}
