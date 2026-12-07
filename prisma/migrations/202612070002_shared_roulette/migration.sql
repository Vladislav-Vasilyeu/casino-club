CREATE TABLE "RouletteRound" (
 "id" TEXT NOT NULL, "opensAt" TIMESTAMP(3) NOT NULL, "closesAt" TIMESTAMP(3) NOT NULL,
 "revealAt" TIMESTAMP(3) NOT NULL, "endsAt" TIMESTAMP(3) NOT NULL, "number" INTEGER NOT NULL,
 "settled" BOOLEAN NOT NULL DEFAULT false, CONSTRAINT "RouletteRound_pkey" PRIMARY KEY ("id"),
 CONSTRAINT "RouletteRound_number_range" CHECK ("number" BETWEEN 0 AND 36),
 CONSTRAINT "RouletteRound_times_order" CHECK ("opensAt" < "closesAt" AND "closesAt" < "revealAt" AND "revealAt" < "endsAt")
);
CREATE UNIQUE INDEX "RouletteRound_opensAt_key" ON "RouletteRound"("opensAt");
CREATE INDEX "RouletteRound_revealAt_idx" ON "RouletteRound"("revealAt");
CREATE TABLE "RouletteWager" (
 "id" TEXT NOT NULL, "userId" TEXT NOT NULL, "roundId" TEXT NOT NULL, "bets" JSONB NOT NULL,
 "stake" INTEGER NOT NULL, "payout" INTEGER, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "RouletteWager_pkey" PRIMARY KEY ("id"), CONSTRAINT "RouletteWager_stake_range" CHECK ("stake" BETWEEN 0 AND 1000),
 CONSTRAINT "RouletteWager_payout_nonnegative" CHECK ("payout" IS NULL OR "payout" >= 0),
 CONSTRAINT "RouletteWager_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "RouletteWager_roundId_fkey" FOREIGN KEY ("roundId") REFERENCES "RouletteRound"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "RouletteWager_roundId_userId_key" ON "RouletteWager"("roundId","userId");
CREATE INDEX "RouletteWager_userId_createdAt_idx" ON "RouletteWager"("userId","createdAt");
