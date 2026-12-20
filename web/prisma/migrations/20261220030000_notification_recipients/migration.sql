-- CreateTable
CREATE TABLE "NotificationRecipient" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "email" TEXT NOT NULL,
    "normalizedEmail" TEXT NOT NULL,
    "newOrders" BOOLEAN NOT NULL DEFAULT true,
    "orderEdited" BOOLEAN NOT NULL DEFAULT false,
    "orderCancelled" BOOLEAN NOT NULL DEFAULT false,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "NotificationRecipient_check_0" CHECK (position >= 0)
);

-- CreateIndex
CREATE UNIQUE INDEX "NotificationRecipient_normalizedEmail_key" ON "NotificationRecipient"("normalizedEmail");
