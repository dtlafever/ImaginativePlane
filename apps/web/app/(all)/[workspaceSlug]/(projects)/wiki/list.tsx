/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useMemo, useState } from "react";
import Link from "next/link";
import { useNavigate, useParams } from "react-router";
import useSWR from "swr";
import { Button } from "@makeplane/propel/elements/button";
import { EPageAccess } from "@plane/constants";
import { getPageName } from "@plane/utils";
import { LogoSpinner } from "@/components/common/logo-spinner";
import { PageHead } from "@/components/core/page-title";
import { WikiPageService } from "@/services/page/wiki-page.service";

export default function WikiList() {
  const { workspaceSlug = "" } = useParams();
  const navigate = useNavigate();
  const service = useMemo(() => new WikiPageService(workspaceSlug), [workspaceSlug]);
  const { data: pages, error } = useSWR(["wiki-pages", workspaceSlug], () => service.list());
  const [creating, setCreating] = useState(false);
  const [creationError, setCreationError] = useState(false);

  const createPage = async (access: EPageAccess) => {
    setCreating(true);
    setCreationError(false);
    try {
      const page = await service.create({ access });
      await navigate(`/${workspaceSlug}/wiki/${page.id}`);
    } catch {
      setCreationError(true);
    } finally {
      setCreating(false);
    }
  };

  return (
    <main className="h-full overflow-y-auto p-6">
      <PageHead title="Wiki" />
      <div className="mx-auto max-w-4xl">
        <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-heading-lg-semibold">Wiki</h1>
          {pages && (
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                size="sm"
                stretch="auto"
                disabled={creating}
                onClick={() => createPage(EPageAccess.PRIVATE)}
              >
                New private page
              </Button>
              <Button
                variant="primary"
                size="sm"
                stretch="auto"
                disabled={creating}
                onClick={() => createPage(EPageAccess.PUBLIC)}
              >
                New shared page
              </Button>
            </div>
          )}
        </header>
        {creationError && <p role="alert">Could not create the page. Try again.</p>}
        {error && <p role="alert">Wiki pages are unavailable.</p>}
        {!pages && !error && <LogoSpinner />}
        {pages && (
          <div className="grid gap-6 md:grid-cols-2">
            {[
              { label: "Shared", access: EPageAccess.PUBLIC },
              { label: "Private", access: EPageAccess.PRIVATE },
            ].map(({ label, access }) => {
              const section = pages.filter((page) => page.access === access);
              return (
                <section key={access} className="rounded-lg border border-subtle">
                  <h2 className="border-b border-subtle px-4 py-3 text-body-md-semibold">{label}</h2>
                  <ul className="divide-y divide-subtle">
                    {section.map((page) => (
                      <li key={page.id}>
                        <Link
                          className="block px-4 py-3 hover:bg-layer-1-hover"
                          href={`/${workspaceSlug}/wiki/${page.id}`}
                        >
                          {getPageName(page.name)}
                        </Link>
                      </li>
                    ))}
                  </ul>
                  {!section.length && <p className="px-4 py-3 text-secondary">No pages yet</p>}
                </section>
              );
            })}
          </div>
        )}
      </div>
    </main>
  );
}
