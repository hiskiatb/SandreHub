import { createRoot } from "react-dom/client";
import SMScreens from "./app/dtu/SMScreens.jsx";
const tab = location.hash.slice(1) || "home";
createRoot(document.getElementById("r")).render(<div style={{ maxWidth: 420, margin: "0 auto", padding: 16, background: "#F4F5F7", fontFamily: "sans-serif" }}><SMScreens tab={tab} me={{ id: "s", full_name: "Muhammad Zulham" }} preview={false} NotifScreen={() => null} flash={() => {}} /></div>);
