const { field, login, request } = require("./rehearsal.cjs"),
  fs = require("node:fs");
// node scripts/field.cjs [actions.json] [dive] [scenario]
const [
  file = "data/drift.json",
  name = "drift-" + Date.now(),
  scenario = /passage/.test(file) ? "mirror" : undefined,
] = process.argv.slice(2);
if (!/^[a-z0-9-]{1,40}$/.test(name)) throw Error("Invalid dive name");
(async () => {
  await field(JSON.parse(fs.readFileSync(file)), name, scenario);
  fs.mkdirSync("exports", { recursive: true });
  fs.writeFileSync(
    `exports/${name}.json`,
    JSON.stringify(
      await request(`api/dive/${name}/export`, await login("scientist")),
      null,
      2,
    ),
  );
  console.log("exports/" + name + ".json");
})();
