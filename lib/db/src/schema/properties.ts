import { createInsertSchema } from "drizzle-zod";
import { index, integer, jsonb, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";
import { z } from "zod/v4";
import { businessesTable } from "./businesses";
import { clientsTable } from "./clients";
import { prospectsTable } from "./prospects";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

export type PropertyReferenceDocumentRecord = {
  id: string;
  displayName: string;
  originalFileName: string;
  contentType: string;
  size: number;
  category: "site_plan" | "landscape_drawing" | "engineering_plan" | "property_sketch" | "existing_takeoff" | "photograph" | "other";
  objectPath: string;
  status: "uploading" | "available" | "archived";
  uploadedBy: string | null;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
};

export const propertiesTable = pgTable("properties", {
  id: serial("id").primaryKey(),
  businessId: integer("business_id").notNull().references(() => businessesTable.id, { onDelete: "restrict" }),
  clientId: integer("client_id").references(() => clientsTable.id, { onDelete: "set null" }),
  prospectId: integer("prospect_id").references((): AnyPgColumn => prospectsTable.id, { onDelete: "set null" }),
  propertyType: text("property_type"),
  label: text("label").notNull(),
  street: text("street"),
  city: text("city"),
  state: text("state"),
  zip: text("zip"),
  notes: text("notes"),
  referenceDocuments: jsonb("reference_documents").$type<PropertyReferenceDocumentRecord[]>().notNull().default([]),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (table) => [
  index("properties_business_client_idx").on(table.businessId, table.clientId),
]);

export const insertPropertySchema = createInsertSchema(propertiesTable).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertProperty = z.infer<typeof insertPropertySchema>;
export type Property = typeof propertiesTable.$inferSelect;

