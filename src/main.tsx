import { createRoot } from "react-dom/client";
import { App } from "./App";
import { missingToken } from "./platform";
import "./styles.css";

const root = createRoot(document.getElementById("root")!);
if (missingToken) {
  // A page in a browser needs the address with the token, as the tool ui_url gives it.
  root.render(
    <p style={{ margin: "3rem auto", maxWidth: 520, font: "16px system-ui", lineHeight: 1.5 }}>
      Diese Seite braucht die Adresse mit Zugangsschlüssel (…/#t=…). Claude nennt sie mit dem Werkzeug <b>ui_url</b>, oder sie steht in
      der Datei server.json im Ordner .vvps des Benutzerverzeichnisses.
    </p>,
  );
} else {
  root.render(<App />);
}
