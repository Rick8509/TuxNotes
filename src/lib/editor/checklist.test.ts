import { describe, expect, it } from "vitest";
import { checkedLastOrder, targetIndex, tidiedOrder } from "./checklist";

describe("targetIndex (where a ticked/unticked item moves)", () => {
  it("ticked items go to the bottom", () => {
    // [milk ✓(just ticked), eggs, bread] → milk after bread
    expect(targetIndex([true, false, false], 0)).toBe(2);
    // already last
    expect(targetIndex([false, false, true], 2)).toBe(2);
  });
  it("unticked items go just after the last unticked item", () => {
    // [a, b, c(✓ → just unticked), d ✓, e ✓] stays right after b
    expect(targetIndex([false, false, false, true, true], 2)).toBe(2);
    // [a, b ✓, c ✓, d (just unticked)] → after a
    expect(targetIndex([false, true, true, false], 3)).toBe(1);
    // everything else ticked → to the top
    expect(targetIndex([true, true, false], 2)).toBe(0);
  });
});

describe("checkedLastOrder", () => {
  it("keeps order within unticked and ticked groups", () => {
    expect(checkedLastOrder([true, false, true, false])).toEqual([1, 3, 0, 2]);
    expect(checkedLastOrder([])).toEqual([]);
  });
});

describe("tidiedOrder (the list after a tick, with Move checked items to the bottom on)", () => {
  // Apples, Coffee✓, Butter✓, Milk, Rice, Bread, Eggs: Coffee and Butter ticked while the setting was off.
  const before = [false, true, true, false, false, false, false];
  const names = ["Apples", "Coffee", "Butter", "Milk", "Rice", "Bread", "Eggs"];
  const after = (states: boolean[], index: number) => tidiedOrder(states, index).map((i) => names[i]);

  it("ticking one also moves the items ticked earlier below the unticked ones (b15)", () => {
    const ticked = [...before];
    ticked[5] = true; // Bread
    expect(after(ticked, 5)).toEqual(["Apples", "Milk", "Rice", "Eggs", "Coffee", "Butter", "Bread"]);
  });

  it("unticking one puts it after the last unticked item, the ticked ones below", () => {
    const unticked = [...before];
    unticked[1] = false; // Coffee
    expect(after(unticked, 1)).toEqual(["Apples", "Milk", "Rice", "Bread", "Eggs", "Coffee", "Butter"]);
  });

  it("in a list that's already tidy, only the item that changed moves", () => {
    expect(tidiedOrder([true, false, true], 0)).toEqual([1, 2, 0]); // ticked the first: to the bottom
    expect(tidiedOrder([false, false, true], 2)).toEqual([0, 1, 2]); // ticked the last: stays
    expect(tidiedOrder([false, true, false], 2)).toEqual([0, 2, 1]); // unticked the last: above the ticked
  });
});
