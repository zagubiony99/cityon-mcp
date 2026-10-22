// Punkt wejścia Workera. Workers pozwala tu tylko na domyślny eksport z handlerem,
// dlatego cała logika siedzi w server.ts.
import { handler } from "./server.js";

export default handler;
