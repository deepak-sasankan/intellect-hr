import { createApp } from "./app.js";

const port = Number(process.env.PORT ?? 3000);
const app = createApp({ dataDir: process.env.DATA_DIR ?? "data", sessionSecret: process.env.SESSION_SECRET });
app.listen(port, process.env.HOST ?? "127.0.0.1", () => console.log(`IntellectHR on http://localhost:${port}  (sample data; demo password is in the README)`));
