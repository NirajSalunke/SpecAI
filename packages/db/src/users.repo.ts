import { and, eq, isNull, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { users, webhookEvents } from "./schema.js";

export interface ClerkProfile {
  email: string;
  firstName: string | null;
  lastName: string | null;
  username: string | null;
  imageUrl: string | null;
  lastSignInAt: Date | null;
  clerkUpdatedAt: Date;
}

interface Delivery {
  svixId: string;
  clerkUserId: string;
  eventAt: Date;
  eventType: "user.created" | "user.updated" | "user.deleted";
}

export type UserChange = Delivery & (
  | { eventType: "user.created" | "user.updated"; profile: ClerkProfile }
  | { eventType: "user.deleted" }
);

type Transaction = Parameters<Parameters<PostgresJsDatabase["transaction"]>[0]>[0];

export async function getUserByClerkId(db: PostgresJsDatabase, clerkUserId: string) {
  const [user] = await db.select().from(users).where(eq(users.clerkUserId, clerkUserId));
  return user;
}

async function upsertUserFromClerk(tx: Transaction, change: Extract<UserChange, { profile: ClerkProfile }>) {
  // A deletion can arrive first, before Clerk has ever supplied us with an email.
  const [deleted] = await tx.select({ id: webhookEvents.svixId }).from(webhookEvents).where(and(
    eq(webhookEvents.clerkUserId, change.clerkUserId),
    eq(webhookEvents.eventType, "user.deleted"),
    eq(webhookEvents.status, "processed"),
  )).limit(1);
  if (deleted) return;

  const snapshot = { ...change.profile, clerkEventAt: change.eventAt };
  await tx.insert(users).values({ ...snapshot, clerkUserId: change.clerkUserId })
    .onConflictDoUpdate({
      target: users.clerkUserId,
      set: { ...snapshot, updatedAt: sql`now()` },
      setWhere: and(isNull(users.deletedAt), sql`
        (${users.clerkUpdatedAt}, ${users.clerkEventAt}) <
        (excluded.clerk_updated_at, excluded.clerk_event_at)`),
    });
}

async function softDeleteUserByClerkId(tx: Transaction, change: Delivery) {
  await tx.update(users).set({ deletedAt: change.eventAt, updatedAt: sql`now()` })
    .where(and(eq(users.clerkUserId, change.clerkUserId), isNull(users.deletedAt)));
}

export async function processUserChange(db: PostgresJsDatabase, change: UserChange) {
  const delivery = {
    svixId: change.svixId, eventType: change.eventType,
    clerkUserId: change.clerkUserId, eventAt: change.eventAt,
  };
  try {
    await db.transaction(async (tx) => {
      // Serialize concurrent deliveries even when no users row exists to lock yet.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${change.clerkUserId}, 0))`);
      const [claim] = await tx.insert(webhookEvents).values({ ...delivery, status: "pending" })
        .onConflictDoUpdate({
          target: webhookEvents.svixId, set: { status: "pending", error: null },
          setWhere: eq(webhookEvents.status, "failed"),
        }).returning({ id: webhookEvents.svixId });
      if (!claim) return;
      if (change.eventType === "user.deleted") await softDeleteUserByClerkId(tx, change);
      else await upsertUserFromClerk(tx, change);
      await tx.update(webhookEvents).set({ status: "processed", processedAt: sql`now()` })
        .where(eq(webhookEvents.svixId, change.svixId));
    });
  } catch (error) {
    // Record a retryable failure after rollback. A successful racing retry always wins.
    await db.insert(webhookEvents).values({
      ...delivery, status: "failed", error: "Profile transaction failed",
    }).onConflictDoNothing();
    throw error;
  }
}
