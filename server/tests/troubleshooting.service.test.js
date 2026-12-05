import { describe, expect, test } from "vitest";

import {
  getTroubleshooting,
} from "../src/modules/troubleshooting/troubleshooting.service.js";

describe("Troubleshooting assistant", () => {
  test("suggests network steps from the title", () => {
    const result = getTroubleshooting({
      title: "Wi-Fi is not working",
      description: "Cannot connect in the library.",
    });

    expect(result.status).toBe(200);
    expect(
      result.suggestions.map((item) => item.id),
    ).toContain("network");

    expect(result.suggestions[0].steps.length).toBeGreaterThan(0);
  });

  test("checks the description and ignores capitalization", () => {
    const result = getTroubleshooting({
      title: "Need help",
      description: "I forgot my PASSWORD.",
    });

    expect(
      result.suggestions.map((item) => item.id),
    ).toContain("password");
  });

  test("suggests software troubleshooting", () => {
    const result = getTroubleshooting({
      title: "Application keeps crashing",
      description: "It closes when I open a document.",
    });

    expect(result.suggestions[0].id).toBe("software");
  });

  test("suggests printer troubleshooting", () => {
    const result = getTroubleshooting({
      title: "Printer is not responding",
      description: "The printer shows an error.",
    });

    expect(result.suggestions[0].id).toBe("printer");
  });

  test("returns no specific suggestion for an unmatched issue", () => {
    const result = getTroubleshooting({
      title: "Broken chair",
      description: "The seat is damaged.",
    });

    expect(result.status).toBe(200);
    expect(result.suggestions).toEqual([]);
    expect(result.message).toContain("continue");
  });

  test("can return two relevant suggestions", () => {
    const result = getTroubleshooting({
      title: "VPN login problem",
      description: "My password is not accepted.",
    });

    expect(
      result.suggestions.map((item) => item.id),
    ).toEqual(["password", "network"]);
  });

  test("rejects empty input", () => {
    const result = getTroubleshooting({
      title: " ",
      description: "",
    });

    expect(result.status).toBe(400);
  });

  test("rejects missing or non-text input", () => {
    expect(getTroubleshooting().status).toBe(400);

    expect(
      getTroubleshooting({
        title: 123,
        description: "Example",
      }).status,
    ).toBe(400);
  });

  test("rejects text exceeding ticket limits", () => {
    expect(
      getTroubleshooting({
        title: "x".repeat(151),
        description: "",
      }).status,
    ).toBe(400);

    expect(
      getTroubleshooting({
        title: "Example",
        description: "x".repeat(2001),
      }).status,
    ).toBe(400);
  });
});