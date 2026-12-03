// Staff/field verification uses Node.js to check browser API shims and isolated React test cleanup. Fixtures are test evidence, not proof of deployed services.
import "@testing-library/jest-dom/vitest";
import "fake-indexeddb/auto";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

Object.defineProperty(window, "scrollTo", { value: () => {}, writable: true });

afterEach(() => cleanup());
