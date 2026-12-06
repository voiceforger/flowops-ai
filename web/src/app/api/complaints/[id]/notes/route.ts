import { getConfig } from "@/lib/config";
import { noteInputSchema } from "@/lib/domain";
import { BadRequestError, errorResponse, handleRouteError, json, readJson, validationError } from "@/lib/http";
import { addNote, isUuid } from "@/lib/repo/complaints";

export async function POST(req: Request, ctx: RouteContext<"/api/complaints/[id]/notes">) {
  try {
    const { id } = await ctx.params;
    if (!isUuid(id)) return errorResponse(404, "Complaint not found.");
    const parsed = noteInputSchema.safeParse(await readJson(req, 8000));
    if (!parsed.success) return validationError(parsed.error);
    const note = await addNote(id, parsed.data.body, getConfig().staffName);
    if (!note) return errorResponse(404, "Complaint not found.");
    return json({ note }, 201);
  } catch (err) {
    if (err instanceof BadRequestError) return errorResponse(400, err.message);
    return handleRouteError(err, "POST /api/complaints/[id]/notes");
  }
}
