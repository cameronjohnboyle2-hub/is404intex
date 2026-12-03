// Shared Vitest setup: register DOM matchers for the staff component suites.
import "@testing-library/jest-dom/vitest";
import "fake-indexeddb/auto";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

Object.defineProperty(window, "scrollTo", { value: () => {}, writable: true });

afterEach(() => cleanup());
