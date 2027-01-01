"use client";

import { useEffect, useState } from "react";

const SESSION_KEY = "mt_splash_v3";
/** Un poco más que toda la animación (globals.css): ahí se saca del DOM. */
const TOTAL_MS = 2300;

/**
 * Corre antes del primer paint: si en esta sesión ya se vio, la pantalla de
 * carga queda oculta (html[data-splash=off]) sin llegar a parpadear.
 */
const SEEN_SCRIPT = `try{if(sessionStorage.getItem("${SESSION_KEY}")==="1")document.documentElement.dataset.splash="off";else sessionStorage.setItem("${SESSION_KEY}","1")}catch(e){}`;

export function SplashSeenScript() {
  return <script dangerouslySetInnerHTML={{ __html: SEEN_SCRIPT }} />;
}

/**
 * Pantalla de carga inicial, una vez por sesión: cuatro piezas (presupuesto,
 * tarjetas, vencimientos e inversiones) llegan desde las esquinas y encajan en
 * una sola; después la pantalla sube como un telón y deja ver la app. Viene en el HTML del servidor y se anima
 * sólo con CSS, así que arranca con el primer paint. Un toque la saltea.
 */
export function SplashScreen() {
  const [done, setDone] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setDone(true), TOTAL_MS);
    return () => clearTimeout(timer);
  }, []);

  if (done) return null;

  return (
    <div aria-hidden className="splash" onClick={() => setDone(true)}>
      <div className="splash-glow" />
      <div className="splash-mosaic">
        {/* Presupuesto */}
        <div className="splash-tile splash-tile-budget">
          <svg viewBox="0 0 48 48" fill="none" className="splash-donut">
            <circle cx="24" cy="24" r="16" stroke="#fff" strokeOpacity="0.35" strokeWidth="8" />
            <path d="M24 8a16 16 0 1 1-15.2 21" stroke="#fff" strokeWidth="8" strokeLinecap="round" />
          </svg>
        </div>
        {/* Tarjetas */}
        <div className="splash-tile splash-tile-cards">
          <svg viewBox="0 0 48 48" fill="none" className="splash-pop">
            <rect x="5" y="11" width="38" height="26" rx="5" fill="#fff" />
            <path d="M5 19h38" stroke="#6d4be0" strokeWidth="5" />
            <path d="M11 30h10" stroke="#6d4be0" strokeOpacity="0.5" strokeWidth="3" strokeLinecap="round" />
          </svg>
        </div>
        {/* Vencimientos */}
        <div className="splash-tile splash-tile-dues">
          <svg viewBox="0 0 48 48" fill="none" className="splash-pop">
            <path d="M16 6v8M32 6v8" stroke="#fff" strokeWidth="4" strokeLinecap="round" />
            <rect x="7" y="10" width="34" height="32" rx="6" fill="#fff" />
            <path d="M7 19h34" stroke="#f08a00" strokeOpacity="0.45" strokeWidth="2.5" />
            <path d="m17 30 5 5 9-10" stroke="#f08a00" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
        {/* Inversiones */}
        <div className="splash-tile splash-tile-invest">
          <span className="splash-bars">
            <i style={{ height: "38%" }} />
            <i style={{ height: "62%" }} />
            <i style={{ height: "100%" }} />
          </span>
        </div>
      </div>
      <p className="splash-title font-display">Tus finanzas</p>
      <p className="splash-tagline">En un solo lugar</p>
    </div>
  );
}
