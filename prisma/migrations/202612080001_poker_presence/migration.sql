CREATE TABLE "PokerPresence" (
  "clientId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "sequence" INTEGER NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PokerPresence_pkey" PRIMARY KEY ("clientId"),
  CONSTRAINT "PokerPresence_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "PokerPresence_userId_expiresAt_idx" ON "PokerPresence"("userId", "expiresAt");
