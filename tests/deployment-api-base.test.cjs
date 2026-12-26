const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const source = fs.readFileSync(require.resolve("../frontend/app.js"), "utf8");
const match = source.match(/function resolveApiBase\([^}]+\}/);
assert.ok(match, "frontend must define the tested API-base resolver");
const resolveApiBase = vm.runInNewContext(`(${match[0]})`);

assert.equal(resolveApiBase("localhost", "http://localhost:3000", null), "http://localhost:5000");
assert.equal(resolveApiBase("127.0.0.1", "http://127.0.0.1:5000", "http://localhost:5000"), "http://localhost:5000");
assert.equal(resolveApiBase("twiggy-genie-yc4t.onrender.com", "https://twiggy-genie-yc4t.onrender.com", null), "https://twiggy-genie-yc4t.onrender.com");
assert.equal(resolveApiBase("twiggy-genie-yc4t.onrender.com", "https://twiggy-genie-yc4t.onrender.com", "http://localhost:5000"), "https://twiggy-genie-yc4t.onrender.com");
assert.equal(resolveApiBase("app.example.com", "https://app.example.com", "https://api.example.com"), "https://api.example.com");
console.log("Production API origin: 5 regression cases passed");
