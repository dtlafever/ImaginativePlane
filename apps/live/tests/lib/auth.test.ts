/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { once } from "node:events";
import { HocuspocusProvider } from "@hocuspocus/provider";
import { Hocuspocus } from "@hocuspocus/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { WebSocketServer } from "ws";
import * as Y from "yjs";

const { currentUser, getPageAccess } = vi.hoisted(() => ({ currentUser: vi.fn(), getPageAccess: vi.fn() }));
vi.mock("@/services/user.service", () => ({
  UserService: class {
    currentUser = currentUser;
    getPageAccess = getPageAccess;
  },
}));

import { beforeHandleWikiMessage, guardWikiDelivery, onAuthenticate } from "@/lib/auth";
import { AppError } from "@/lib/errors";
import type { HocusPocusServerContext } from "@/types";

const PAGE_ID = "11111111-1111-4111-8111-111111111111";

const connect = (documentName = PAGE_ID, documentType: string | null = "project_page") => {
  const context = {} as HocusPocusServerContext;
  const connectionConfig = { readOnly: false };
  const result = onAuthenticate({
    requestHeaders: {},
    // a hostile client picks any projectId it likes
    requestParameters: new URLSearchParams({
      workspaceSlug: "ws",
      projectId: "attacker-project",
      ...(documentType === null ? {} : { documentType }),
    }),
    context,
    token: JSON.stringify({ id: "user-1", cookie: "session=abc" }),
    documentName,
    connectionConfig,
  });
  return { result, context, connectionConfig };
};

describe("onAuthenticate page authorization", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentUser.mockResolvedValue({ id: "user-1", display_name: "U" });
  });

  it("rejects a connection to a page the user cannot access", async () => {
    // APIService rejects with an AppError carrying the response status.
    getPageAccess.mockRejectedValue(new AppError("Page not found", { statusCode: 404 }));
    await expect(connect().result).rejects.toMatchObject({ code: "AUTH_PAGE_ACCESS_DENIED" });
    expect(getPageAccess).toHaveBeenCalledWith("session=abc", "ws", PAGE_ID, "view");
  });

  it("refuses a failed check under its own code, not as a denial", async () => {
    getPageAccess.mockRejectedValue(new AppError("Too many requests", { statusCode: 429, code: "ERR_BAD_RESPONSE" }));
    await expect(connect().result).rejects.toMatchObject({ code: "ERR_BAD_RESPONSE" });
  });

  it("refuses the connection when the answer has no read_only", async () => {
    getPageAccess.mockResolvedValue({ project_id: "real-project" });
    await expect(connect().result).rejects.toMatchObject({ code: "AUTH_PAGE_ACCESS_UNKNOWN" });
  });

  it.each(["server_agent", "ai_agent", "sync_agent", "team_page", "bogus", null])(
    "rejects documentType %s before any check",
    async (type) => {
      await expect(connect(PAGE_ID, type).result).rejects.toMatchObject({ code: "AUTH_INVALID_DOCUMENT_TYPE" });
      expect(currentUser).not.toHaveBeenCalled();
      expect(getPageAccess).not.toHaveBeenCalled();
    }
  );

  it("selects the Workspace Wiki adapter from the authorized page scope", async () => {
    getPageAccess.mockResolvedValue({ scope: "workspace", project_id: null, read_only: false });
    const { result, context } = connect(PAGE_ID, "workspace_page");
    await expect(result).resolves.toBeDefined();
    expect(context).toMatchObject({ documentType: "workspace_page", projectId: null });
    await expect(connect(PAGE_ID, "project_page").result).rejects.toMatchObject({ code: "AUTH_PAGE_ACCESS_DENIED" });
  });

  it("blocks updates and reconnects after Wiki access is revoked", async () => {
    getPageAccess.mockResolvedValue({ scope: "workspace", project_id: null, read_only: false });
    const { result, context } = connect(PAGE_ID, "workspace_page");
    await result;
    getPageAccess.mockRejectedValue(new AppError("Page not found", { statusCode: 404 }));
    const connection = { readOnly: false } as Parameters<typeof beforeHandleWikiMessage>[0]["connection"];
    await expect(beforeHandleWikiMessage({ context, documentName: PAGE_ID, connection })).rejects.toThrow(
      "Wiki page access denied"
    );
    await expect(connect(PAGE_ID, "workspace_page").result).rejects.toMatchObject({ code: "AUTH_PAGE_ACCESS_DENIED" });
  });

  it("stops delivering Wiki edits to an idle connection after revocation", async () => {
    let revoked = false;
    currentUser.mockImplementation(async (cookie: string) => ({ id: cookie, display_name: cookie }));
    getPageAccess.mockImplementation(async (cookie: string) => {
      if (revoked && cookie === "viewer") throw new AppError("Page not found", { statusCode: 404 });
      return { scope: "workspace", project_id: null, read_only: false };
    });

    const server = new Hocuspocus({
      quiet: true,
      onAuthenticate,
      beforeHandleMessage: beforeHandleWikiMessage,
      connected: async (payload) => guardWikiDelivery(payload),
    });
    const socket = new WebSocketServer({ host: "127.0.0.1", port: 0 });
    socket.on("connection", (ws, request) => server.handleConnection(ws, request));
    await once(socket, "listening");
    const { port } = socket.address() as { port: number };
    const url = `ws://127.0.0.1:${port}?documentType=workspace_page&workspaceSlug=ws`;
    const connectUser = (id: string, document: Y.Doc) =>
      new HocuspocusProvider({
        url,
        name: PAGE_ID,
        document,
        token: JSON.stringify({ id, cookie: id }),
        awareness: null,
      });

    const writerDoc = new Y.Doc();
    const viewerDoc = new Y.Doc();
    const writer = connectUser("writer", writerDoc);
    const viewer = connectUser("viewer", viewerDoc);
    try {
      await vi.waitFor(() => expect(writer.isSynced && viewer.isSynced).toBe(true));
      writerDoc.getText().insert(0, "Before revocation");
      await vi.waitFor(() => expect(viewerDoc.getText().toString()).toBe("Before revocation"));

      revoked = true;
      writerDoc.getText().insert(0, "After revocation ");
      await vi.waitFor(() => expect(server.documents.get(PAGE_ID)?.getConnectionsCount()).toBe(1));
      expect(viewerDoc.getText().toString()).toBe("Before revocation");
    } finally {
      writer.destroy();
      viewer.destroy();
      writerDoc.destroy();
      viewerDoc.destroy();
      for (const client of socket.clients) client.terminate();
      await new Promise<void>((resolve) => socket.close(() => resolve()));
    }
  });

  it("uses the checked page's project and read-only flag, not the socket's", async () => {
    getPageAccess.mockResolvedValue({ project_id: "real-project", read_only: true });
    const { result, context, connectionConfig } = connect();
    await expect(result).resolves.toEqual({ user: { id: "user-1", name: "U" } });
    expect(context.projectId).toBe("real-project");
    expect(connectionConfig.readOnly).toBe(true);
  });
});
