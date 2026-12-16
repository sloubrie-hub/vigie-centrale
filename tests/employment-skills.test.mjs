import test from "node:test";
import assert from "node:assert/strict";
import { compareEmploymentSkills } from "../lib/employment-skills.ts";

test("ROME v63: K1801 is the exact CIP fiche with separate skills categories", () => {
  const x = compareEmploymentSkills("K1801", [], 4);
  assert.match(x.title, /insertion professionnelle/);
  assert.equal(x.version, 63);
  assert.deepEqual(x.categories.map(c => c.label), ["savoir-faire", "savoirs", "savoir-être"]);
  assert.ok(x.categories.every(c => c.reference.length > 0));
  assert.equal(x.covered, 0);
  assert.equal(compareEmploymentSkills("K9999", [], 0), null);
  assert.equal(compareEmploymentSkills("__proto__", [], 0), null);
});
test("exact normalized comparison, structured soft skills, strongest status and one offer per skill", () => {
  const x = compareEmploymentSkills("K1801", [
    { id: "one", competences: [{ libelle: "Contrats de travail", exigence: "S" }, { libelle: "contrats de travail", exigence: "E" }], softSkills: [{ libelle: "Avoir le sens du service" }] },
    { id: "one", competences: [{ libelle: "contrats de travail" }] },
    { id: "two", competences: [{ libelle: "Animer un jeu de rôle" }, { libelle: "CONTRATS DE TRAVAIL", exigence: "S" }] },
    { id: "three", competences: "not-an-array" },
  ], 6);
  assert.equal(x.covered, 2);
  assert.equal(x.total, 6);
  const known = x.categories[1].reference.find(s => s.label === "Contrats de travail");
  assert.deepEqual([known.offers, known.required, known.desired, known.unspecified], [2, 1, 1, 0]);
  assert.equal(known.examples.length, 2);
  assert.equal(x.categories[2].reference.find(s => s.label === "Avoir le sens du service").offers, 1);
  assert.equal(x.other[0].label, "Animer un jeu de rôle");
  assert.ok(x.categories[0].reference.some(s => s.offers === 0));
});
