import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  EMPTY_FILTER_STATE,
  countActiveFilters,
  hasActiveFilters,
  matchesFilters,
} from "./reservation-filters.js";

describe("reservation-filters", () => {
  const getOwner = (r: any) => r.user_name || "Member";

  it("includes accessMissing: false in EMPTY_FILTER_STATE and counts it in countActiveFilters/hasActiveFilters", () => {
    assert.equal(EMPTY_FILTER_STATE.accessMissing, false);
    assert.equal(countActiveFilters(EMPTY_FILTER_STATE), 0);
    assert.equal(hasActiveFilters(EMPTY_FILTER_STATE), false);

    const withAccessMissing = {
      ...EMPTY_FILTER_STATE,
      accessMissing: true,
    };
    assert.equal(countActiveFilters(withAccessMissing), 1);
    assert.equal(hasActiveFilters(withAccessMissing), true);
  });

  it("matchesFilters filters approved and ongoing reservations by doorAccessSet when accessMissing is true", () => {
    const filter = {
      ...EMPTY_FILTER_STATE,
      accessMissing: true,
    };

    assert.equal(
      matchesFilters(
        { id: "1", status: "approved", doorAccessSet: false },
        filter,
        getOwner,
      ),
      true,
    );
    assert.equal(
      matchesFilters(
        { id: "2", status: "ongoing", doorAccessSet: false },
        filter,
        getOwner,
      ),
      true,
    );
    assert.equal(
      matchesFilters(
        { id: "3", status: "approved", doorAccessSet: true },
        filter,
        getOwner,
      ),
      false,
    );
    assert.equal(
      matchesFilters(
        { id: "4", status: "pending", doorAccessSet: false },
        filter,
        getOwner,
      ),
      false,
    );
    assert.equal(
      matchesFilters(
        { id: "5", status: "completed", doorAccessSet: false },
        filter,
        getOwner,
      ),
      false,
    );
    assert.equal(
      matchesFilters(
        { id: "6", status: "cancelled", doorAccessSet: false },
        filter,
        getOwner,
      ),
      false,
    );
  });
});
