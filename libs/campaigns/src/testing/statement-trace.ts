/**
 * The transaction statements and the writes among `statements`, as a traced database recorded
 * them, for specs that pin where the campaigns writes open and close their transactions: a
 * transaction that moves, splits or loses a savepoint changes the trace. Reads are left out, and
 * each write is named by its verb, table, conflict clause and the columns it sets, so the trace
 * does not depend on how the SQL is spelled.
 */
export function traceStatements(statements: readonly string[]): string[] {
  return statements.flatMap((statement) => describeStatement(statement) ?? []);
}

/** Names a transaction statement or a write; `undefined` for a read. */
function describeStatement(statement: string): string | undefined {
  const text = statement.replace(/\s+/g, ' ').replaceAll('"', '').trim();
  const control = /^(BEGIN|COMMIT|SAVEPOINT|RELEASE|ROLLBACK TO|ROLLBACK)\b/i.exec(text);

  if (control) {
    return control[1].toUpperCase();
  }

  const insert = /^INSERT (OR \w+ )?INTO (\w+)/i.exec(text);

  if (insert) {
    const or = (insert.at(1) ?? '').toUpperCase();
    const conflict = /ON CONFLICT ?\([^)]*\) DO (NOTHING|UPDATE SET (.*))$/i.exec(text);
    const updated = conflict?.at(2);
    const onConflict = conflict
      ? updated === undefined
        ? ' ON CONFLICT DO NOTHING'
        : ` ON CONFLICT DO UPDATE SET ${setColumns(updated)}`
      : '';

    return `INSERT ${or}INTO ${insert[2]}${onConflict}`;
  }

  const update = /^UPDATE (\w+) SET (.*?) WHERE /i.exec(text);

  if (update) {
    return `UPDATE ${update[1]} SET ${setColumns(update[2])}`;
  }

  const remove = /^DELETE FROM (\w+)/i.exec(text);

  return remove ? `DELETE FROM ${remove[1]}` : undefined;
}

/**
 * The columns a `SET` clause assigns, sorted: SQLite reads every right-hand side from the row as
 * it was before the update, so their order carries no meaning, and Drizzle writes them in the
 * table's column order.
 */
function setColumns(assignments: string): string {
  return [...assignments.matchAll(/(?:^|, )(\w+) = /g)]
    .map((match) => match[1])
    .sort()
    .join(', ');
}
