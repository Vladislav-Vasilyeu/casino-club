CREATE TABLE "User" (
 "id" TEXT NOT NULL, "name" TEXT NOT NULL, "username" TEXT, "photo" TEXT,
 "balance" INTEGER NOT NULL DEFAULT 10000, "blocked" BOOLEAN NOT NULL DEFAULT false,
 "bonusAt" TIMESTAMP(3), "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "User_pkey" PRIMARY KEY ("id"), CONSTRAINT "User_balance_nonnegative" CHECK ("balance" >= 0)
);
CREATE TABLE "Ledger" (
 "id" TEXT NOT NULL, "userId" TEXT NOT NULL, "amount" INTEGER NOT NULL, "kind" TEXT NOT NULL,
 "detail" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "Ledger_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "Session" (
 "token" TEXT NOT NULL, "userId" TEXT NOT NULL, "expiresAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "Session_pkey" PRIMARY KEY ("token")
);
CREATE TABLE "Game" (
 "id" TEXT NOT NULL, "userId" TEXT NOT NULL, "kind" TEXT NOT NULL, "active" BOOLEAN NOT NULL DEFAULT true,
 "state" JSONB NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "Game_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "Request" (
 "id" TEXT NOT NULL, "userId" TEXT NOT NULL, "response" JSONB NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "Request_pkey" PRIMARY KEY ("userId", "id")
);
CREATE TABLE "PokerTable" ("id" TEXT NOT NULL, "state" JSONB NOT NULL, CONSTRAINT "PokerTable_pkey" PRIMARY KEY ("id"));
CREATE TABLE "Setting" ("key" TEXT NOT NULL, "value" TEXT NOT NULL, CONSTRAINT "Setting_pkey" PRIMARY KEY ("key"));
CREATE TABLE "Audit" ("id" TEXT NOT NULL, "actor" TEXT NOT NULL, "action" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "Audit_pkey" PRIMARY KEY ("id"));
CREATE INDEX "Ledger_userId_createdAt_idx" ON "Ledger"("userId", "createdAt");
CREATE INDEX "Game_userId_active_idx" ON "Game"("userId", "active");
CREATE UNIQUE INDEX "Game_one_active_per_user" ON "Game"("userId") WHERE "active" = true;
ALTER TABLE "Ledger" ADD CONSTRAINT "Ledger_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Game" ADD CONSTRAINT "Game_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Request" ADD CONSTRAINT "Request_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
