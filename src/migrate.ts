import "reflect-metadata";
import { db } from "./store";
// Controlled schema step: runs once per release, before either replica starts.
db.initialize()
  .then(() => db.runMigrations({ transaction: "all" }))
  .then((done) => {
    console.log(JSON.stringify({ migrated: done.map((m) => m.name) }));
    return db.destroy();
  })
  .catch((e) => {
    console.error("Migration failed:", e.message);
    process.exit(1);
  });
