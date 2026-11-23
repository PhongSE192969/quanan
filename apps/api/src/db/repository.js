// ============================================================================
// TRANSACTIONAL DATABASE REPOSITORY ENGINE (SUPABASE POSTGRESQL + PRISMA)
// Nguồn dữ liệu chuẩn duy nhất (Single Source of Truth): Supabase PostgreSQL.
// Đã tắt hoàn toàn in-memory fallback cho các giao dịch tài chính và thực đơn.
// ============================================================================

import crypto from 'node:crypto';
import {
  testSupabaseConnection,
  getSupabasePrismaClient,
  saveSupabaseUrlsToEnvFile,
} from '../config/supabase.js';
import { generateCode } from '../utils/crypto.js';

class AsyncMutex {
  constructor() {
    this._queue = [];
    this._locked = false;
  }

  acquire() {
    return new Promise((resolve) => {
      const release = () => {
        const next = this._queue.shift();
        if (next) {
          next();
        } else {
          this._locked = false;
        }
      };

      if (!this._locked) {
        this._locked = true;
        resolve(release);
      } else {
        this._queue.push(() => resolve(release));
      }
    });
  }
}

function toIso(val) {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString();
  return String(val);
}

function toDateOrNull(val) {
  if (!val) return null;
  return val instanceof Date ? val : new Date(val);
}

function normalizeRowDates(row, dateFields = []) {
  if (!row) return row;
  const copy = { ...row };
  for (const f of dateFields) {
    if (copy[f] !== undefined) {
      copy[f] = toIso(copy[f]);
    }
  }
  return copy;
}

function createEmptyState() {
  return {
    restaurant: null,
    roles: [],
    users: [],
    bankConfigs: [],
    menuCategories: [],
    menuItems: [],
    menuAvailabilityLogs: [],
    tables: [],
    tableSessions: [],
    orders: [],
    orderItems: [],
    bills: [],
    cashDeclarations: [],
    cashConfirmations: [],
    bankTransfers: [],
    payments: [],
    shifts: [],
    cashMovements: [],
    reconciliations: [],
    refundsAndAdjustments: [],
    ledgerEntries: [],
    idempotencyRecords: [],
    auditLogs: [],
  };
}

class TransactionalStore {
  constructor() {
    this.mutex = new AsyncMutex();
    this.prismaClient = null;
    this.supabaseConnected = false;
    this.supabaseConnectionError = null;
    this.state = createEmptyState();
  }

  async ensureConnected() {
    if (!this.supabaseConnected || !this.prismaClient) {
      await this.initDatabaseConnection();
    }
  }

  async initDatabaseConnection(customDatabaseUrl = null) {
    const check = await testSupabaseConnection(customDatabaseUrl);
    if (!check.connected) {
      this.prismaClient = null;
      this.supabaseConnected = false;
      this.supabaseConnectionError = check.messageVi;
      throw new Error(
        `[DB_PROVIDER_MODE=prisma] Bắt buộc kết nối Supabase PostgreSQL (Đã tắt in-memory fallback): ${check.messageVi}`
      );
    }

    this.prismaClient = getSupabasePrismaClient(customDatabaseUrl);
    this.supabaseConnected = true;
    this.supabaseConnectionError = null;

    if (check.tablesReady) {
      await this.loadStateFromSupabase();
    }

    return {
      mode: 'supabase_postgresql_prisma',
      supabaseConfigured: check.configured,
      supabaseConnected: true,
      tablesReady: check.tablesReady,
      publicTablesCount: check.publicTablesCount ?? 0,
      latencyMs: check.latencyMs || null,
      maskedUrl: check.maskedUrl,
      message: check.messageVi,
    };
  }

  /**
   * Tải 100% trạng thái thực tế từ các bảng trên Supabase PostgreSQL (Không dùng dữ liệu mẫu cứng)
   */
  async loadStateFromSupabase() {
    if (!this.prismaClient) {
      throw new Error('Chưa khởi tạo PrismaClient kết nối tới Supabase.');
    }

    const [
      restaurant,
      roles,
      users,
      bankConfigs,
      menuCategories,
      menuItems,
      menuAvailabilityLogs,
      tables,
      tableSessions,
      orders,
      orderItems,
      bills,
      cashDeclarations,
      cashConfirmations,
      bankTransfers,
      payments,
      shifts,
      cashMovements,
      reconciliations,
      refundsAndAdjustments,
      ledgerEntries,
      idempotencyRecords,
      auditLogs,
    ] = await Promise.all([
      this.prismaClient.restaurant.findFirst(),
      this.prismaClient.role.findMany(),
      this.prismaClient.user.findMany({ orderBy: { createdAt: 'asc' } }),
      this.prismaClient.bankAccountConfig.findMany({ orderBy: { createdAt: 'desc' } }),
      this.prismaClient.menuCategory.findMany({ orderBy: { sortOrder: 'asc' } }),
      this.prismaClient.menuItem.findMany({ orderBy: { createdAt: 'asc' } }),
      this.prismaClient.menuAvailabilityLog.findMany({ orderBy: { changedAt: 'desc' }, take: 150 }),
      this.prismaClient.restaurantTable.findMany({ orderBy: { tableCode: 'asc' } }),
      this.prismaClient.tableSession.findMany({ orderBy: { openedAt: 'desc' } }),
      this.prismaClient.order.findMany({ orderBy: { submittedAt: 'desc' } }),
      this.prismaClient.orderItem.findMany({ orderBy: { createdAt: 'asc' } }),
      this.prismaClient.bill.findMany({ orderBy: { createdAt: 'desc' } }),
      this.prismaClient.customerCashDeclaration.findMany({ orderBy: { declaredAt: 'desc' } }),
      this.prismaClient.staffCashConfirmation.findMany({ orderBy: { confirmedAt: 'desc' } }),
      this.prismaClient.bankTransferAttempt.findMany({ orderBy: { createdAt: 'desc' } }),
      this.prismaClient.paymentTransaction.findMany({ orderBy: { createdAt: 'desc' } }),
      this.prismaClient.shift.findMany({ orderBy: { openedAt: 'desc' } }),
      this.prismaClient.cashDrawerMovement.findMany({ orderBy: { createdAt: 'desc' } }),
      this.prismaClient.shiftReconciliation.findMany({ orderBy: { createdAt: 'desc' } }),
      this.prismaClient.refundAndAdjustment.findMany({ orderBy: { createdAt: 'desc' } }),
      this.prismaClient.financialLedgerEntry.findMany({ orderBy: { occurredAt: 'asc' } }),
      this.prismaClient.idempotencyRecord.findMany({ orderBy: { createdAt: 'desc' }, take: 500 }),
      this.prismaClient.auditLog.findMany({ orderBy: { occurredAt: 'desc' }, take: 250 }),
    ]);

    this.state = {
      restaurant: restaurant
        ? normalizeRowDates(restaurant, ['createdAt', 'updatedAt'])
        : null,
      roles,
      users: users.map((r) => normalizeRowDates(r, ['createdAt', 'updatedAt'])),
      bankConfigs: bankConfigs.map((r) => normalizeRowDates(r, ['createdAt', 'updatedAt'])),
      menuCategories: menuCategories.map((r) => normalizeRowDates(r, ['createdAt', 'updatedAt'])),
      menuItems: menuItems.map((r) => normalizeRowDates(r, ['createdAt', 'updatedAt'])),
      menuAvailabilityLogs: menuAvailabilityLogs.map((r) => normalizeRowDates(r, ['changedAt'])),
      tables: tables.map((r) => normalizeRowDates(r, ['createdAt', 'updatedAt'])),
      tableSessions: tableSessions.map((r) =>
        normalizeRowDates(r, ['openedAt', 'activatedAt', 'closedAt'])
      ),
      orders: orders.map((r) =>
        normalizeRowDates(r, ['submittedAt', 'acceptedAt', 'readyAt', 'servedAt', 'cancelledAt'])
      ),
      orderItems: orderItems.map((r) =>
        normalizeRowDates(r, ['cancelledAt', 'createdAt', 'updatedAt'])
      ),
      bills: bills.map((r) => normalizeRowDates(r, ['lockedAt', 'paidAt', 'createdAt', 'updatedAt'])),
      cashDeclarations: cashDeclarations.map((r) =>
        normalizeRowDates(r, ['handoverClaimedAt', 'declaredAt'])
      ),
      cashConfirmations: cashConfirmations.map((r) => normalizeRowDates(r, ['confirmedAt'])),
      bankTransfers: bankTransfers.map((r) =>
        normalizeRowDates(r, ['customerClaimedAt', 'verifiedAt', 'createdAt'])
      ),
      payments: payments.map((r) => normalizeRowDates(r, ['createdAt'])),
      shifts: shifts.map((r) => normalizeRowDates(r, ['openedAt', 'closedAt', 'lockedAt'])),
      cashMovements: cashMovements.map((r) => normalizeRowDates(r, ['createdAt'])),
      reconciliations: reconciliations.map((r) => normalizeRowDates(r, ['createdAt'])),
      refundsAndAdjustments: refundsAndAdjustments.map((r) => normalizeRowDates(r, ['createdAt'])),
      ledgerEntries: ledgerEntries.map((r) => normalizeRowDates(r, ['occurredAt'])),
      idempotencyRecords: idempotencyRecords.map((r) => normalizeRowDates(r, ['createdAt'])),
      auditLogs: auditLogs.map((r) => normalizeRowDates(r, ['occurredAt'])),
    };

    return this.state;
  }

  /**
   * Đồng bộ nguyên tử (ACID) các bản ghi được thêm mới hoặc cập nhật trong giao dịch lên Supabase PostgreSQL
   */
  async persistDiffToSupabase(before, after) {
    if (!this.prismaClient || !this.supabaseConnected) {
      throw new Error(
        'Mất kết nối tới Supabase PostgreSQL. Giao dịch tài chính đã bị hủy để bảo vệ toàn vẹn dữ liệu (Không dùng in-memory fallback).'
      );
    }

    const getChangedRows = (beforeArr = [], afterArr = [], keyField = 'id') => {
      const beforeMap = new Map(beforeArr.map((item) => [item[keyField], JSON.stringify(item)]));
      return afterArr.filter((item) => beforeMap.get(item[keyField]) !== JSON.stringify(item));
    };

    const changedUsers = getChangedRows(before.users, after.users);
    const changedBanks = getChangedRows(before.bankConfigs, after.bankConfigs);
    const changedCategories = getChangedRows(before.menuCategories, after.menuCategories);
    const changedMenuItems = getChangedRows(before.menuItems, after.menuItems);
    const changedAvailLogs = getChangedRows(before.menuAvailabilityLogs, after.menuAvailabilityLogs);
    const changedShifts = getChangedRows(before.shifts, after.shifts);
    const changedTables = getChangedRows(before.tables, after.tables);
    const changedSessions = getChangedRows(before.tableSessions, after.tableSessions);
    const changedOrders = getChangedRows(before.orders, after.orders);
    const changedOrderItems = getChangedRows(before.orderItems, after.orderItems);
    const changedBills = getChangedRows(before.bills, after.bills);
    const changedDecls = getChangedRows(before.cashDeclarations, after.cashDeclarations);
    const changedConfs = getChangedRows(before.cashConfirmations, after.cashConfirmations);
    const changedTransfers = getChangedRows(before.bankTransfers, after.bankTransfers);
    const changedPayments = getChangedRows(before.payments, after.payments);
    const changedMovements = getChangedRows(before.cashMovements, after.cashMovements);
    const changedRecons = getChangedRows(before.reconciliations, after.reconciliations);
    const changedAdjustments = getChangedRows(before.refundsAndAdjustments, after.refundsAndAdjustments);
    const changedLedger = getChangedRows(before.ledgerEntries, after.ledgerEntries);
    const changedIdem = getChangedRows(before.idempotencyRecords, after.idempotencyRecords, 'key');
    const changedAudits = getChangedRows(before.auditLogs, after.auditLogs);

    const restaurantChanged =
      JSON.stringify(before.restaurant) !== JSON.stringify(after.restaurant);

    await this.prismaClient.$transaction(
      async (tx) => {
        if (restaurantChanged && after.restaurant) {
          const r = after.restaurant;
          await tx.restaurant.upsert({
            where: { id: r.id },
            update: {
              name: r.name,
              address: r.address,
              phone: r.phone,
              taxRatePercent: r.taxRatePercent,
              serviceChargePercent: r.serviceChargePercent,
              requireStaffTableActivation: r.requireStaffTableActivation,
              blindCashCountEnabled: r.blindCashCountEnabled,
              managerDiscrepancyLimitVnd: r.managerDiscrepancyLimitVnd,
              updatedAt: toDateOrNull(r.updatedAt) || new Date(),
            },
            create: {
              ...r,
              createdAt: toDateOrNull(r.createdAt) || new Date(),
              updatedAt: toDateOrNull(r.updatedAt) || new Date(),
            },
          });
        }

        for (const u of changedUsers) {
          await tx.user.upsert({
            where: { id: u.id },
            update: {
              fullName: u.fullName,
              passwordHash: u.passwordHash,
              pinHash: u.pinHash,
              roleCode: u.roleCode,
              isActive: u.isActive,
              updatedAt: toDateOrNull(u.updatedAt) || new Date(),
            },
            create: {
              ...u,
              createdAt: toDateOrNull(u.createdAt) || new Date(),
              updatedAt: toDateOrNull(u.updatedAt) || new Date(),
            },
          });
        }

        for (const b of changedBanks) {
          await tx.bankAccountConfig.upsert({
            where: { id: b.id },
            update: {
              isActive: b.isActive,
              updatedAt: toDateOrNull(b.updatedAt) || new Date(),
            },
            create: {
              ...b,
              createdAt: toDateOrNull(b.createdAt) || new Date(),
              updatedAt: toDateOrNull(b.updatedAt) || new Date(),
            },
          });
        }

        for (const c of changedCategories) {
          await tx.menuCategory.upsert({
            where: { id: c.id },
            update: {
              nameVi: c.nameVi,
              sortOrder: c.sortOrder,
              isActive: c.isActive,
              updatedAt: toDateOrNull(c.updatedAt) || new Date(),
            },
            create: {
              ...c,
              createdAt: toDateOrNull(c.createdAt) || new Date(),
              updatedAt: toDateOrNull(c.updatedAt) || new Date(),
            },
          });
        }

        for (const m of changedMenuItems) {
          await tx.menuItem.upsert({
            where: { id: m.id },
            update: {
              categoryId: m.categoryId,
              nameVi: m.nameVi,
              descriptionVi: m.descriptionVi,
              priceVnd: m.priceVnd,
              imageUrl: m.imageUrl,
              availabilityStatus: m.availabilityStatus,
              isVisible: m.isVisible,
              prepTimeMinutes: m.prepTimeMinutes,
              updatedAt: toDateOrNull(m.updatedAt) || new Date(),
            },
            create: {
              ...m,
              createdAt: toDateOrNull(m.createdAt) || new Date(),
              updatedAt: toDateOrNull(m.updatedAt) || new Date(),
            },
          });
        }

        for (const l of changedAvailLogs) {
          await tx.menuAvailabilityLog.upsert({
            where: { id: l.id },
            update: {},
            create: {
              ...l,
              changedAt: toDateOrNull(l.changedAt) || new Date(),
            },
          });
        }

        for (const sh of changedShifts) {
          await tx.shift.upsert({
            where: { id: sh.id },
            update: {
              closedByUserId: sh.closedByUserId,
              approvedByUserId: sh.approvedByUserId,
              confirmedNetCashCollectionsVnd: sh.confirmedNetCashCollectionsVnd,
              otherCashInflowsVnd: sh.otherCashInflowsVnd,
              cashRefundsVnd: sh.cashRefundsVnd,
              authorizedCashExpensesVnd: sh.authorizedCashExpensesVnd,
              cashTransfersOutVnd: sh.cashTransfersOutVnd,
              expectedClosingCashVnd: sh.expectedClosingCashVnd,
              actualCountedCashVnd: sh.actualCountedCashVnd,
              cashDiscrepancyVnd: sh.cashDiscrepancyVnd,
              status: sh.status,
              cashierNote: sh.cashierNote,
              managerApprovalNote: sh.managerApprovalNote,
              closedAt: toDateOrNull(sh.closedAt),
              lockedAt: toDateOrNull(sh.lockedAt),
            },
            create: {
              ...sh,
              openedAt: toDateOrNull(sh.openedAt) || new Date(),
              closedAt: toDateOrNull(sh.closedAt),
              lockedAt: toDateOrNull(sh.lockedAt),
            },
          });
        }

        for (const t of changedTables) {
          await tx.restaurantTable.upsert({
            where: { id: t.id },
            update: {
              tableNameVi: t.tableNameVi,
              areaNameVi: t.areaNameVi,
              seatCapacity: t.seatCapacity,
              status: t.status,
              activeSessionId: t.activeSessionId,
              qrSecretToken: t.qrSecretToken,
              isActive: t.isActive,
              updatedAt: toDateOrNull(t.updatedAt) || new Date(),
            },
            create: {
              ...t,
              createdAt: toDateOrNull(t.createdAt) || new Date(),
              updatedAt: toDateOrNull(t.updatedAt) || new Date(),
            },
          });
        }

        for (const s of changedSessions) {
          await tx.tableSession.upsert({
            where: { id: s.id },
            update: {
              status: s.status,
              activatedByUserId: s.activatedByUserId,
              closedInShiftId: s.closedInShiftId,
              activatedAt: toDateOrNull(s.activatedAt),
              closedAt: toDateOrNull(s.closedAt),
            },
            create: {
              ...s,
              openedAt: toDateOrNull(s.openedAt) || new Date(),
              activatedAt: toDateOrNull(s.activatedAt),
              closedAt: toDateOrNull(s.closedAt),
            },
          });
        }

        for (const o of changedOrders) {
          await tx.order.upsert({
            where: { id: o.id },
            update: {
              status: o.status,
              totalAmountVnd: o.totalAmountVnd,
              acceptedAt: toDateOrNull(o.acceptedAt),
              readyAt: toDateOrNull(o.readyAt),
              servedAt: toDateOrNull(o.servedAt),
              cancelledAt: toDateOrNull(o.cancelledAt),
              cancelledByUserId: o.cancelledByUserId,
              cancelReason: o.cancelReason,
            },
            create: {
              ...o,
              submittedAt: toDateOrNull(o.submittedAt) || new Date(),
              acceptedAt: toDateOrNull(o.acceptedAt),
              readyAt: toDateOrNull(o.readyAt),
              servedAt: toDateOrNull(o.servedAt),
              cancelledAt: toDateOrNull(o.cancelledAt),
            },
          });
        }

        for (const oi of changedOrderItems) {
          await tx.orderItem.upsert({
            where: { id: oi.id },
            update: {
              status: oi.status,
              cancelledAt: toDateOrNull(oi.cancelledAt),
              cancelledByUserId: oi.cancelledByUserId,
              cancelReason: oi.cancelReason,
              updatedAt: toDateOrNull(oi.updatedAt) || new Date(),
            },
            create: {
              ...oi,
              cancelledAt: toDateOrNull(oi.cancelledAt),
              createdAt: toDateOrNull(oi.createdAt) || new Date(),
              updatedAt: toDateOrNull(oi.updatedAt) || new Date(),
            },
          });
        }

        for (const b of changedBills) {
          await tx.bill.upsert({
            where: { id: b.id },
            update: {
              status: b.status,
              subtotalVnd: b.subtotalVnd,
              discountVnd: b.discountVnd,
              discountReason: b.discountReason,
              taxVnd: b.taxVnd,
              serviceChargeVnd: b.serviceChargeVnd,
              totalAmountVnd: b.totalAmountVnd,
              paidAmountVnd: b.paidAmountVnd,
              refundedAmountVnd: b.refundedAmountVnd,
              balanceDueVnd: b.balanceDueVnd,
              settledInShiftId: b.settledInShiftId,
              version: b.version,
              lockedAt: toDateOrNull(b.lockedAt),
              paidAt: toDateOrNull(b.paidAt),
              updatedAt: toDateOrNull(b.updatedAt) || new Date(),
            },
            create: {
              ...b,
              lockedAt: toDateOrNull(b.lockedAt),
              paidAt: toDateOrNull(b.paidAt),
              createdAt: toDateOrNull(b.createdAt) || new Date(),
              updatedAt: toDateOrNull(b.updatedAt) || new Date(),
            },
          });
        }

        for (const d of changedDecls) {
          await tx.customerCashDeclaration.upsert({
            where: { id: d.id },
            update: {
              status: d.status,
              customerHandoverConfirmed: d.customerHandoverConfirmed,
              handoverClaimedAt: toDateOrNull(d.handoverClaimedAt),
            },
            create: {
              ...d,
              handoverClaimedAt: toDateOrNull(d.handoverClaimedAt),
              declaredAt: toDateOrNull(d.declaredAt) || new Date(),
            },
          });
        }

        for (const c of changedConfs) {
          await tx.staffCashConfirmation.upsert({
            where: { id: c.id },
            update: {},
            create: {
              ...c,
              confirmedAt: toDateOrNull(c.confirmedAt) || new Date(),
            },
          });
        }

        for (const bt of changedTransfers) {
          await tx.bankTransferAttempt.upsert({
            where: { id: bt.id },
            update: {
              verifiedAmountVnd: bt.verifiedAmountVnd,
              discrepancyAmountVnd: bt.discrepancyAmountVnd,
              status: bt.status,
              verificationMethod: bt.verificationMethod,
              externalBankTxnId: bt.externalBankTxnId,
              verifiedByUserId: bt.verifiedByUserId,
              verificationNote: bt.verificationNote,
              overpaymentResolution: bt.overpaymentResolution,
              customerClaimedAt: toDateOrNull(bt.customerClaimedAt),
              verifiedAt: toDateOrNull(bt.verifiedAt),
              shiftId: bt.shiftId,
            },
            create: {
              ...bt,
              customerClaimedAt: toDateOrNull(bt.customerClaimedAt),
              verifiedAt: toDateOrNull(bt.verifiedAt),
              createdAt: toDateOrNull(bt.createdAt) || new Date(),
            },
          });
        }

        for (const p of changedPayments) {
          await tx.paymentTransaction.upsert({
            where: { id: p.id },
            update: {},
            create: {
              ...p,
              createdAt: toDateOrNull(p.createdAt) || new Date(),
            },
          });
        }

        for (const mov of changedMovements) {
          await tx.cashDrawerMovement.upsert({
            where: { id: mov.id },
            update: {},
            create: {
              ...mov,
              createdAt: toDateOrNull(mov.createdAt) || new Date(),
            },
          });
        }

        for (const rec of changedRecons) {
          await tx.shiftReconciliation.upsert({
            where: { id: rec.id },
            update: {
              approvedByUserId: rec.approvedByUserId,
              managerReviewNote: rec.managerReviewNote,
              status: rec.status,
            },
            create: {
              ...rec,
              createdAt: toDateOrNull(rec.createdAt) || new Date(),
            },
          });
        }

        for (const adj of changedAdjustments) {
          await tx.refundAndAdjustment.upsert({
            where: { id: adj.id },
            update: {},
            create: {
              ...adj,
              createdAt: toDateOrNull(adj.createdAt) || new Date(),
            },
          });
        }

        for (const led of changedLedger) {
          await tx.financialLedgerEntry.upsert({
            where: { id: led.id },
            update: {},
            create: {
              ...led,
              occurredAt: toDateOrNull(led.occurredAt) || new Date(),
            },
          });
        }

        for (const idem of changedIdem) {
          await tx.idempotencyRecord.upsert({
            where: { key: idem.key },
            update: {
              responseStatus: idem.responseStatus,
              responseJson: idem.responseJson,
            },
            create: {
              ...idem,
              createdAt: toDateOrNull(idem.createdAt) || new Date(),
            },
          });
        }

        for (const aud of changedAudits) {
          const actorExists =
            aud.actorUserId && after.users.some((u) => u.id === aud.actorUserId);
          await tx.auditLog.upsert({
            where: { id: aud.id },
            update: {},
            create: {
              ...aud,
              actorUserId: actorExists ? aud.actorUserId : null,
              occurredAt: toDateOrNull(aud.occurredAt) || new Date(),
            },
          });
        }
      },
      { maxWait: 15000, timeout: 30000 }
    );
  }

  async configureAndConnectSupabase({ databaseUrl, directUrl }) {
    saveSupabaseUrlsToEnvFile({ databaseUrl, directUrl });
    return this.initDatabaseConnection(databaseUrl);
  }

  /**
   * Thực thi giao dịch ACID nguyên tử với khóa tuần tự (Serializable Mutex Lock)
   * và ghi trực tiếp lên Supabase PostgreSQL qua PrismaClient.$transaction.
   */
  async withTransaction(fn) {
    await this.ensureConnected();
    const release = await this.mutex.acquire();
    const snapshotBefore = structuredClone(this.state);
    try {
      const result = await fn(this.state);
      await this.persistDiffToSupabase(snapshotBefore, this.state);
      return result;
    } catch (error) {
      // Atomic Rollback
      this.state = snapshotBefore;
      throw error;
    } finally {
      release();
    }
  }

  findIdempotency(key, scope) {
    if (!key) return null;
    const compositeKey = `${scope}:${key}`;
    return this.state.idempotencyRecords.find((r) => r.key === compositeKey) || null;
  }

  saveIdempotency(txState, key, scope, responseStatus, responsePayload) {
    if (!key) return;
    const compositeKey = `${scope}:${key}`;
    const existingIdx = txState.idempotencyRecords.findIndex((r) => r.key === compositeKey);
    const record = {
      key: compositeKey,
      scope,
      responseStatus,
      responseJson: JSON.stringify(responsePayload),
      createdAt: new Date().toISOString(),
    };
    if (existingIdx >= 0) {
      txState.idempotencyRecords[existingIdx] = record;
    } else {
      txState.idempotencyRecords.push(record);
    }
  }

  appendAuditLog(
    txState,
    {
      actionCode,
      entityType,
      entityId,
      actorUserId = null,
      actorRole = null,
      shiftId = null,
      tableSessionId = null,
      previousState = null,
      newState = null,
      reasonVi = null,
      ipAddress = '127.0.0.1',
    }
  ) {
    const entry = {
      id: `aud-${crypto.randomUUID()}`,
      actionCode,
      entityType,
      entityId,
      actorUserId,
      actorRole,
      shiftId,
      tableSessionId,
      previousStateJson: previousState ? JSON.stringify(previousState) : null,
      newStateJson: newState ? JSON.stringify(newState) : null,
      reasonVi,
      ipAddress,
      occurredAt: new Date().toISOString(),
    };
    txState.auditLogs.unshift(entry);
    return entry;
  }

  appendLedgerEntry(
    txState,
    {
      shiftId = null,
      billId = null,
      paymentId = null,
      entryType,
      accountBucket,
      amountSignedVnd,
      descriptionVi,
      actorUserId = null,
      isTestRecord = false,
    }
  ) {
    const entry = {
      id: `led-${crypto.randomUUID()}`,
      entryCode: generateCode('LED-'),
      shiftId,
      billId,
      paymentId,
      entryType,
      accountBucket,
      amountSignedVnd: Math.trunc(Number(amountSignedVnd)),
      descriptionVi,
      actorUserId,
      isTestRecord,
      occurredAt: new Date().toISOString(),
    };
    txState.ledgerEntries.push(entry);
    return entry;
  }
}

export const dbStore = new TransactionalStore();
