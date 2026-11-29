export function ownedCandidateQuery(database: D1Database, id: string, owner: string) {
  return database
    .prepare('SELECT * FROM candidates WHERE id=? AND owner=?')
    .bind(id, owner);
}
