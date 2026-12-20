import { z } from "zod";
import { projects, saveProjects } from "@/lib/server/projects";
import { json } from "@/lib/server/respond";
import { route, write } from "@/lib/server/route";

export const dynamic = "force-dynamic";
export const GET = route(async () => projects());

const projectsWrite = z.object({ repos: z.array(z.unknown()) });

export const POST = write(
  async (body) => {
    saveProjects(body.repos);
    return json(await projects(true));
  },
  { body: projectsWrite, json: true, phone: true },
);
