import { servirBilateral } from "./handler.ts";

export const POST = (req: Request) => servirBilateral(req);
