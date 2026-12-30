import assert from "node:assert/strict";
import test from "node:test";
import { defaultPreferences, isChange, wantsEmail } from "../../src/lib/notifications/policy";

test("only known preference keys and boolean values can be saved", () => {
  assert.ok(isChange("comments", false));
  for (const key of ["membershipId", "toString", "__proto__", "updatedAt", null, ["ideas"]]) {
    assert.equal(isChange(key, true), false);
  }
  assert.equal(isChange("newPlans", "false"), false);
});

test("the initial email selection is limited to plans, replies and ideas", () => {
  for (const kind of ["PLAN_CREATED", "PLAN_UPDATED", "PLAN_CANCELLED", "PLAN_RESPONSE", "TIME_SUGGESTED", "IDEA_SAVED"] as const) {
    assert.equal(wantsEmail(kind, null), true, kind);
  }
  for (const kind of ["COMMENT_ADDED", "DAY_BEFORE", "MEMORY_FOLLOW_UP"] as const) {
    assert.equal(wantsEmail(kind, null), false, kind);
  }
});

test("a suggested time follows reply preferences even though it appears in comments", () => {
  const preferences = { ...defaultPreferences, responses: false, comments: true };
  assert.equal(wantsEmail("TIME_SUGGESTED", preferences), false);
  assert.equal(wantsEmail("COMMENT_ADDED", preferences), true);
  assert.equal(wantsEmail("COMMENT_ADDED", { ...preferences, emailEnabled: false }), false);
});
