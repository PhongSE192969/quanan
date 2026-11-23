-- ============================================================================
-- MIGRATION: 20261123000000_init_qr_smart_restaurant
-- Database: Supabase PostgreSQL
-- Description: Complete schema for QR Smart Restaurant Management System
-- ============================================================================

CREATE TABLE "Restaurant" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "taxRatePercent" INTEGER NOT NULL DEFAULT 0,
    "serviceChargePercent" INTEGER NOT NULL DEFAULT 0,
    "requireStaffTableActivation" BOOLEAN NOT NULL DEFAULT true,
    "blindCashCountEnabled" BOOLEAN NOT NULL DEFAULT true,
    "managerDiscrepancyLimitVnd" INTEGER NOT NULL DEFAULT 100000,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Restaurant_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Restaurant_code_key" ON "Restaurant"("code");

CREATE TABLE "BankAccountConfig" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "bankBin" TEXT NOT NULL,
    "bankShortName" TEXT NOT NULL,
    "bankFullName" TEXT NOT NULL,
    "accountNumber" TEXT NOT NULL,
    "accountHolderName" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "integrityHmac" TEXT NOT NULL,
    "updatedByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "BankAccountConfig_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "BankAccountConfig_restaurantId_isActive_idx" ON "BankAccountConfig"("restaurantId", "isActive");

CREATE TABLE "Role" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "nameVi" TEXT NOT NULL,
    "description" TEXT,
    CONSTRAINT "Role_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Role_code_key" ON "Role"("code");

CREATE TABLE "Permission" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    CONSTRAINT "Permission_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Permission_code_key" ON "Permission"("code");

CREATE TABLE "RolePermission" (
    "id" TEXT NOT NULL,
    "roleId" TEXT NOT NULL,
    "permissionId" TEXT NOT NULL,
    CONSTRAINT "RolePermission_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "RolePermission_roleId_permissionId_key" ON "RolePermission"("roleId", "permissionId");

CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "pinHash" TEXT,
    "roleCode" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isTestRecord" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "User_username_key" ON "User"("username");

CREATE TABLE "RestaurantTable" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "tableCode" TEXT NOT NULL,
    "tableNameVi" TEXT NOT NULL,
    "areaNameVi" TEXT NOT NULL,
    "seatCapacity" INTEGER NOT NULL DEFAULT 4,
    "qrSecretToken" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'IDLE',
    "activeSessionId" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "RestaurantTable_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "RestaurantTable_tableCode_key" ON "RestaurantTable"("tableCode");
CREATE UNIQUE INDEX "RestaurantTable_qrSecretToken_key" ON "RestaurantTable"("qrSecretToken");
CREATE INDEX "RestaurantTable_tableCode_status_idx" ON "RestaurantTable"("tableCode", "status");

CREATE TABLE "TableSession" (
    "id" TEXT NOT NULL,
    "sessionCode" TEXT NOT NULL,
    "tableId" TEXT NOT NULL,
    "tableCode" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING_ACTIVATION',
    "customerCount" INTEGER NOT NULL DEFAULT 2,
    "customerAccessToken" TEXT NOT NULL,
    "activationPin" TEXT,
    "activatedByUserId" TEXT,
    "openedInShiftId" TEXT,
    "closedInShiftId" TEXT,
    "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "activatedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "isTestRecord" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "TableSession_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "TableSession_sessionCode_key" ON "TableSession"("sessionCode");
CREATE UNIQUE INDEX "TableSession_customerAccessToken_key" ON "TableSession"("customerAccessToken");
CREATE INDEX "TableSession_tableId_status_idx" ON "TableSession"("tableId", "status");
CREATE INDEX "TableSession_openedInShiftId_idx" ON "TableSession"("openedInShiftId");

CREATE TABLE "MenuCategory" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "nameVi" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "MenuCategory_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MenuCategory_code_key" ON "MenuCategory"("code");

CREATE TABLE "MenuItem" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "sku" TEXT NOT NULL,
    "nameVi" TEXT NOT NULL,
    "descriptionVi" TEXT NOT NULL,
    "priceVnd" INTEGER NOT NULL CHECK ("priceVnd" >= 0),
    "imageUrl" TEXT,
    "availabilityStatus" TEXT NOT NULL DEFAULT 'AVAILABLE',
    "isVisible" BOOLEAN NOT NULL DEFAULT true,
    "prepTimeMinutes" INTEGER NOT NULL DEFAULT 10,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "MenuItem_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MenuItem_sku_key" ON "MenuItem"("sku");
CREATE INDEX "MenuItem_categoryId_availabilityStatus_idx" ON "MenuItem"("categoryId", "availabilityStatus");

CREATE TABLE "MenuAvailabilityLog" (
    "id" TEXT NOT NULL,
    "menuItemId" TEXT NOT NULL,
    "previousStatus" TEXT NOT NULL,
    "newStatus" TEXT NOT NULL,
    "changedByUserId" TEXT NOT NULL,
    "reasonNote" TEXT,
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MenuAvailabilityLog_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "MenuAvailabilityLog_menuItemId_changedAt_idx" ON "MenuAvailabilityLog"("menuItemId", "changedAt");

CREATE TABLE "Order" (
    "id" TEXT NOT NULL,
    "orderCode" TEXT NOT NULL,
    "tableSessionId" TEXT NOT NULL,
    "tableCode" TEXT NOT NULL,
    "batchNumber" INTEGER NOT NULL DEFAULT 1,
    "idempotencyKey" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'SUBMITTED',
    "noteVi" TEXT,
    "totalAmountVnd" INTEGER NOT NULL DEFAULT 0,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acceptedAt" TIMESTAMP(3),
    "readyAt" TIMESTAMP(3),
    "servedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "cancelledByUserId" TEXT,
    "cancelReason" TEXT,
    "isTestRecord" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "Order_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Order_orderCode_key" ON "Order"("orderCode");
CREATE UNIQUE INDEX "Order_tableSessionId_idempotencyKey_key" ON "Order"("tableSessionId", "idempotencyKey");
CREATE INDEX "Order_tableSessionId_status_idx" ON "Order"("tableSessionId", "status");
CREATE INDEX "Order_status_submittedAt_idx" ON "Order"("status", "submittedAt");

CREATE TABLE "OrderItem" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "menuItemId" TEXT NOT NULL,
    "itemNameViSnapshot" TEXT NOT NULL,
    "unitPriceVndSnapshot" INTEGER NOT NULL CHECK ("unitPriceVndSnapshot" >= 0),
    "quantity" INTEGER NOT NULL CHECK ("quantity" > 0),
    "lineTotalVnd" INTEGER NOT NULL CHECK ("lineTotalVnd" >= 0),
    "specialNoteVi" TEXT,
    "status" TEXT NOT NULL DEFAULT 'SUBMITTED',
    "cancelledAt" TIMESTAMP(3),
    "cancelledByUserId" TEXT,
    "cancelReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "OrderItem_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "OrderItem_orderId_status_idx" ON "OrderItem"("orderId", "status");

CREATE TABLE "Bill" (
    "id" TEXT NOT NULL,
    "billCode" TEXT NOT NULL,
    "tableSessionId" TEXT NOT NULL,
    "tableCode" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN_DRAFT',
    "subtotalVnd" INTEGER NOT NULL DEFAULT 0,
    "discountVnd" INTEGER NOT NULL DEFAULT 0,
    "discountReason" TEXT,
    "taxVnd" INTEGER NOT NULL DEFAULT 0,
    "serviceChargeVnd" INTEGER NOT NULL DEFAULT 0,
    "totalAmountVnd" INTEGER NOT NULL DEFAULT 0,
    "paidAmountVnd" INTEGER NOT NULL DEFAULT 0,
    "refundedAmountVnd" INTEGER NOT NULL DEFAULT 0,
    "balanceDueVnd" INTEGER NOT NULL DEFAULT 0,
    "openedInShiftId" TEXT,
    "settledInShiftId" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "lockedAt" TIMESTAMP(3),
    "paidAt" TIMESTAMP(3),
    "isTestRecord" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Bill_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Bill_billCode_key" ON "Bill"("billCode");
CREATE UNIQUE INDEX "Bill_tableSessionId_key" ON "Bill"("tableSessionId");
CREATE INDEX "Bill_status_tableCode_idx" ON "Bill"("status", "tableCode");
CREATE INDEX "Bill_settledInShiftId_idx" ON "Bill"("settledInShiftId");

CREATE TABLE "CustomerCashDeclaration" (
    "id" TEXT NOT NULL,
    "declarationCode" TEXT NOT NULL,
    "billId" TEXT NOT NULL,
    "tableSessionId" TEXT NOT NULL,
    "tableCode" TEXT NOT NULL,
    "billAmountSnapshotVnd" INTEGER NOT NULL CHECK ("billAmountSnapshotVnd" >= 0),
    "declaredCashTenderedVnd" INTEGER NOT NULL CHECK ("declaredCashTenderedVnd" >= "billAmountSnapshotVnd"),
    "expectedChangeVnd" INTEGER NOT NULL CHECK ("expectedChangeVnd" >= 0),
    "customerHandoverConfirmed" BOOLEAN NOT NULL DEFAULT false,
    "handoverClaimedAt" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'DECLARED',
    "idempotencyKey" TEXT NOT NULL,
    "declaredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CustomerCashDeclaration_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CustomerCashDeclaration_declarationCode_key" ON "CustomerCashDeclaration"("declarationCode");
CREATE UNIQUE INDEX "CustomerCashDeclaration_billId_idempotencyKey_key" ON "CustomerCashDeclaration"("billId", "idempotencyKey");
CREATE INDEX "CustomerCashDeclaration_billId_status_idx" ON "CustomerCashDeclaration"("billId", "status");

CREATE TABLE "StaffCashConfirmation" (
    "id" TEXT NOT NULL,
    "confirmationCode" TEXT NOT NULL,
    "billId" TEXT NOT NULL,
    "declarationId" TEXT,
    "shiftId" TEXT NOT NULL,
    "confirmedByUserId" TEXT NOT NULL,
    "billAmountDueVnd" INTEGER NOT NULL CHECK ("billAmountDueVnd" >= 0),
    "customerDeclaredCashVnd" INTEGER,
    "actualCashReceivedVnd" INTEGER NOT NULL CHECK ("actualCashReceivedVnd" >= "billAmountDueVnd"),
    "actualChangeReturnedVnd" INTEGER NOT NULL CHECK ("actualChangeReturnedVnd" >= 0),
    "netCashCollectedVnd" INTEGER NOT NULL CHECK ("netCashCollectedVnd" = "actualCashReceivedVnd" - "actualChangeReturnedVnd"),
    "hasDeclarationDiscrepancy" BOOLEAN NOT NULL DEFAULT false,
    "declarationDiscrepancyAmountVnd" INTEGER NOT NULL DEFAULT 0,
    "discrepancyReasonCode" TEXT,
    "discrepancyExplanation" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "confirmedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "StaffCashConfirmation_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "StaffCashConfirmation_confirmationCode_key" ON "StaffCashConfirmation"("confirmationCode");
CREATE UNIQUE INDEX "StaffCashConfirmation_idempotencyKey_key" ON "StaffCashConfirmation"("idempotencyKey");
CREATE INDEX "StaffCashConfirmation_shiftId_hasDeclarationDiscrepancy_idx" ON "StaffCashConfirmation"("shiftId", "hasDeclarationDiscrepancy");
CREATE INDEX "StaffCashConfirmation_billId_idx" ON "StaffCashConfirmation"("billId");

CREATE TABLE "BankTransferAttempt" (
    "id" TEXT NOT NULL,
    "transferCode" TEXT NOT NULL,
    "billId" TEXT NOT NULL,
    "tableSessionId" TEXT NOT NULL,
    "tableCode" TEXT NOT NULL,
    "shiftId" TEXT,
    "bankBin" TEXT NOT NULL,
    "bankShortName" TEXT NOT NULL DEFAULT 'Vietcombank',
    "accountNumber" TEXT NOT NULL,
    "accountHolderName" TEXT NOT NULL,
    "expectedAmountVnd" INTEGER NOT NULL,
    "verifiedAmountVnd" INTEGER NOT NULL DEFAULT 0,
    "discrepancyAmountVnd" INTEGER NOT NULL DEFAULT 0,
    "paymentReference" TEXT NOT NULL,
    "emvQrPayload" TEXT NOT NULL,
    "vietQrImageUrl" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING_VERIFICATION',
    "verificationMethod" TEXT,
    "externalBankTxnId" TEXT,
    "verifiedByUserId" TEXT,
    "verificationNote" TEXT,
    "overpaymentResolution" TEXT,
    "customerClaimedAt" TIMESTAMP(3),
    "verifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BankTransferAttempt_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "BankTransferAttempt_transferCode_key" ON "BankTransferAttempt"("transferCode");
CREATE UNIQUE INDEX "BankTransferAttempt_paymentReference_key" ON "BankTransferAttempt"("paymentReference");
CREATE UNIQUE INDEX "BankTransferAttempt_externalBankTxnId_key" ON "BankTransferAttempt"("externalBankTxnId");
CREATE INDEX "BankTransferAttempt_billId_status_idx" ON "BankTransferAttempt"("billId", "status");

CREATE TABLE "PaymentTransaction" (
    "id" TEXT NOT NULL,
    "paymentCode" TEXT NOT NULL,
    "billId" TEXT NOT NULL,
    "shiftId" TEXT NOT NULL,
    "paymentMethod" TEXT NOT NULL,
    "grossAmountVnd" INTEGER NOT NULL,
    "changeReturnedVnd" INTEGER NOT NULL DEFAULT 0,
    "netCollectedVnd" INTEGER NOT NULL,
    "cashConfirmationId" TEXT,
    "bankTransferId" TEXT,
    "recordedByUserId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'COMPLETED',
    "isTestRecord" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PaymentTransaction_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PaymentTransaction_paymentCode_key" ON "PaymentTransaction"("paymentCode");
CREATE INDEX "PaymentTransaction_shiftId_paymentMethod_idx" ON "PaymentTransaction"("shiftId", "paymentMethod");
CREATE INDEX "PaymentTransaction_billId_idx" ON "PaymentTransaction"("billId");

CREATE TABLE "Shift" (
    "id" TEXT NOT NULL,
    "shiftCode" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "shiftNameVi" TEXT NOT NULL,
    "operatingDate" TEXT NOT NULL,
    "responsibleCashierId" TEXT NOT NULL,
    "openedByUserId" TEXT NOT NULL,
    "closedByUserId" TEXT,
    "approvedByUserId" TEXT,
    "openingCashBalanceVnd" INTEGER NOT NULL,
    "confirmedNetCashCollectionsVnd" INTEGER NOT NULL DEFAULT 0,
    "otherCashInflowsVnd" INTEGER NOT NULL DEFAULT 0,
    "cashRefundsVnd" INTEGER NOT NULL DEFAULT 0,
    "authorizedCashExpensesVnd" INTEGER NOT NULL DEFAULT 0,
    "cashTransfersOutVnd" INTEGER NOT NULL DEFAULT 0,
    "expectedClosingCashVnd" INTEGER NOT NULL DEFAULT 0,
    "actualCountedCashVnd" INTEGER,
    "cashDiscrepancyVnd" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "cashierNote" TEXT,
    "managerApprovalNote" TEXT,
    "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMP(3),
    "lockedAt" TIMESTAMP(3),
    "isTestRecord" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "Shift_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Shift_shiftCode_key" ON "Shift"("shiftCode");
CREATE INDEX "Shift_status_operatingDate_idx" ON "Shift"("status", "operatingDate");

CREATE TABLE "CashDrawerMovement" (
    "id" TEXT NOT NULL,
    "movementCode" TEXT NOT NULL,
    "shiftId" TEXT NOT NULL,
    "movementType" TEXT NOT NULL,
    "amountSignedVnd" INTEGER NOT NULL,
    "amountAbsVnd" INTEGER NOT NULL,
    "referenceBillId" TEXT,
    "performedByUserId" TEXT NOT NULL,
    "approvedByUserId" TEXT,
    "reasonVi" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CashDrawerMovement_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CashDrawerMovement_movementCode_key" ON "CashDrawerMovement"("movementCode");
CREATE INDEX "CashDrawerMovement_shiftId_movementType_idx" ON "CashDrawerMovement"("shiftId", "movementType");

CREATE TABLE "ShiftReconciliation" (
    "id" TEXT NOT NULL,
    "reconciliationCode" TEXT NOT NULL,
    "shiftId" TEXT NOT NULL,
    "attemptNumber" INTEGER NOT NULL DEFAULT 1,
    "openingCashBalanceVnd" INTEGER NOT NULL,
    "confirmedNetCashCollectionsVnd" INTEGER NOT NULL,
    "otherCashInflowsVnd" INTEGER NOT NULL,
    "cashRefundsVnd" INTEGER NOT NULL,
    "authorizedCashExpensesVnd" INTEGER NOT NULL,
    "cashTransfersOutVnd" INTEGER NOT NULL,
    "expectedClosingCashVnd" INTEGER NOT NULL,
    "actualCountedCashVnd" INTEGER NOT NULL,
    "cashDiscrepancyVnd" INTEGER NOT NULL,
    "discrepancyType" TEXT NOT NULL,
    "denominationBreakdownJson" TEXT,
    "cashierExplanation" TEXT,
    "managerReviewNote" TEXT,
    "countedByUserId" TEXT NOT NULL,
    "approvedByUserId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'RECORDED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ShiftReconciliation_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ShiftReconciliation_reconciliationCode_key" ON "ShiftReconciliation"("reconciliationCode");
CREATE INDEX "ShiftReconciliation_shiftId_attemptNumber_idx" ON "ShiftReconciliation"("shiftId", "attemptNumber");

CREATE TABLE "RefundAndAdjustment" (
    "id" TEXT NOT NULL,
    "adjustmentCode" TEXT NOT NULL,
    "billId" TEXT,
    "shiftId" TEXT NOT NULL,
    "adjustmentType" TEXT NOT NULL,
    "amountVnd" INTEGER NOT NULL,
    "paymentChannel" TEXT NOT NULL,
    "reasonVi" TEXT NOT NULL,
    "requestedByUserId" TEXT NOT NULL,
    "approvedByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RefundAndAdjustment_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "RefundAndAdjustment_adjustmentCode_key" ON "RefundAndAdjustment"("adjustmentCode");
CREATE INDEX "RefundAndAdjustment_shiftId_adjustmentType_idx" ON "RefundAndAdjustment"("shiftId", "adjustmentType");

CREATE TABLE "FinancialLedgerEntry" (
    "id" TEXT NOT NULL,
    "entryCode" TEXT NOT NULL,
    "shiftId" TEXT,
    "billId" TEXT,
    "paymentId" TEXT,
    "entryType" TEXT NOT NULL,
    "accountBucket" TEXT NOT NULL,
    "amountSignedVnd" INTEGER NOT NULL,
    "descriptionVi" TEXT NOT NULL,
    "actorUserId" TEXT,
    "isTestRecord" BOOLEAN NOT NULL DEFAULT false,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FinancialLedgerEntry_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "FinancialLedgerEntry_entryCode_key" ON "FinancialLedgerEntry"("entryCode");
CREATE INDEX "FinancialLedgerEntry_accountBucket_occurredAt_idx" ON "FinancialLedgerEntry"("accountBucket", "occurredAt");
CREATE INDEX "FinancialLedgerEntry_shiftId_idx" ON "FinancialLedgerEntry"("shiftId");

CREATE TABLE "IdempotencyRecord" (
    "key" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "responseStatus" INTEGER NOT NULL,
    "responseJson" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "IdempotencyRecord_pkey" PRIMARY KEY ("key")
);

CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "actionCode" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "actorUserId" TEXT,
    "actorRole" TEXT,
    "shiftId" TEXT,
    "tableSessionId" TEXT,
    "previousStateJson" TEXT,
    "newStateJson" TEXT,
    "reasonVi" TEXT,
    "ipAddress" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AuditLog_entityType_entityId_idx" ON "AuditLog"("entityType", "entityId");
CREATE INDEX "AuditLog_actionCode_occurredAt_idx" ON "AuditLog"("actionCode", "occurredAt");
CREATE INDEX "AuditLog_shiftId_idx" ON "AuditLog"("shiftId");

-- Foreign Key Constraints
ALTER TABLE "BankAccountConfig" ADD CONSTRAINT "BankAccountConfig_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "RolePermission" ADD CONSTRAINT "RolePermission_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "Role"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RolePermission" ADD CONSTRAINT "RolePermission_permissionId_fkey" FOREIGN KEY ("permissionId") REFERENCES "Permission"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "User" ADD CONSTRAINT "User_roleCode_fkey" FOREIGN KEY ("roleCode") REFERENCES "Role"("code") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "RestaurantTable" ADD CONSTRAINT "RestaurantTable_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TableSession" ADD CONSTRAINT "TableSession_tableId_fkey" FOREIGN KEY ("tableId") REFERENCES "RestaurantTable"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MenuCategory" ADD CONSTRAINT "MenuCategory_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MenuItem" ADD CONSTRAINT "MenuItem_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MenuItem" ADD CONSTRAINT "MenuItem_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "MenuCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MenuAvailabilityLog" ADD CONSTRAINT "MenuAvailabilityLog_menuItemId_fkey" FOREIGN KEY ("menuItemId") REFERENCES "MenuItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Order" ADD CONSTRAINT "Order_tableSessionId_fkey" FOREIGN KEY ("tableSessionId") REFERENCES "TableSession"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_menuItemId_fkey" FOREIGN KEY ("menuItemId") REFERENCES "MenuItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_tableSessionId_fkey" FOREIGN KEY ("tableSessionId") REFERENCES "TableSession"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CustomerCashDeclaration" ADD CONSTRAINT "CustomerCashDeclaration_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StaffCashConfirmation" ADD CONSTRAINT "StaffCashConfirmation_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StaffCashConfirmation" ADD CONSTRAINT "StaffCashConfirmation_declarationId_fkey" FOREIGN KEY ("declarationId") REFERENCES "CustomerCashDeclaration"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "StaffCashConfirmation" ADD CONSTRAINT "StaffCashConfirmation_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "Shift"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StaffCashConfirmation" ADD CONSTRAINT "StaffCashConfirmation_confirmedByUserId_fkey" FOREIGN KEY ("confirmedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "BankTransferAttempt" ADD CONSTRAINT "BankTransferAttempt_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PaymentTransaction" ADD CONSTRAINT "PaymentTransaction_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PaymentTransaction" ADD CONSTRAINT "PaymentTransaction_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "Shift"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Shift" ADD CONSTRAINT "Shift_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Shift" ADD CONSTRAINT "Shift_responsibleCashierId_fkey" FOREIGN KEY ("responsibleCashierId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CashDrawerMovement" ADD CONSTRAINT "CashDrawerMovement_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "Shift"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ShiftReconciliation" ADD CONSTRAINT "ShiftReconciliation_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "Shift"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "RefundAndAdjustment" ADD CONSTRAINT "RefundAndAdjustment_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "FinancialLedgerEntry" ADD CONSTRAINT "FinancialLedgerEntry_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "Shift"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
