import { and, eq, sql } from 'drizzle-orm';
import { compendiumRecords, selectRow, type DrizzleDb } from '@storywarden/core/database';
import {
  COMPENDIUM_RECORD_COLUMNS,
  compendiumRecordRow,
  materializeRecord,
  type CompendiumRecordRow
} from './rows';
import type { CompendiumLookupInput, CompendiumRecord } from '../../../domain/rules-lookup.types';

/** Finds single compendium records of a pack. The related records and play bundles share it. */
export class CompendiumLookup {
  constructor(private readonly db: DrizzleDb) {}

  /** Finds one record of `kind` in the pack by id, then by name, then by alias. */
  getEntry(input: CompendiumLookupInput): CompendiumRecord | null {
    const row =
      this.getRowById(input.packId, input.kind, input.idOrName) ??
      this.getRowByName(input) ??
      this.getRowByAlias(input);

    return row ? materializeRecord(row) : null;
  }

  /** The stored row of one record, by id only, or `undefined` when the pack has no such record. */
  getRowById(packId: string, kind: string, recordId: string): CompendiumRecordRow | undefined {
    return selectRow(
      this.db
        .select(COMPENDIUM_RECORD_COLUMNS)
        .from(compendiumRecords)
        .where(
          and(
            eq(compendiumRecords.packId, packId),
            eq(compendiumRecords.kind, kind),
            eq(compendiumRecords.recordId, recordId)
          )
        ),
      compendiumRecordRow
    );
  }

  private getRowByName(input: CompendiumLookupInput): CompendiumRecordRow | undefined {
    return selectRow(
      this.db
        .select(COMPENDIUM_RECORD_COLUMNS)
        .from(compendiumRecords)
        .where(
          and(
            eq(compendiumRecords.packId, input.packId),
            eq(compendiumRecords.kind, input.kind),
            sql`${compendiumRecords.name} = ${input.idOrName} COLLATE NOCASE`
          )
        )
        .limit(1),
      compendiumRecordRow
    );
  }

  /** The first record with an alias equal to `input.idOrName`, ignoring case. */
  private getRowByAlias(input: CompendiumLookupInput): CompendiumRecordRow | undefined {
    return selectRow(
      this.db
        .select(COMPENDIUM_RECORD_COLUMNS)
        .from(compendiumRecords)
        .innerJoin(sql`json_each(${compendiumRecords.aliasesJson}) AS aliases`, sql`1 = 1`)
        .where(
          and(
            eq(compendiumRecords.packId, input.packId),
            eq(compendiumRecords.kind, input.kind),
            sql`lower(CAST(aliases.value AS TEXT)) = lower(${input.idOrName})`
          )
        )
        .limit(1),
      compendiumRecordRow
    );
  }
}
