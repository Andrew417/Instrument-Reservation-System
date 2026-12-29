import React from "react";

interface SnowflakeConfig {
  left: string;
  size: number;
  opacity: number;
  duration: number;
  delay: number;
  drift: number;
  blur: number;
}

const SNOWFLAKES: SnowflakeConfig[] = [
  { left: "3%", size: 3, opacity: 0.72, duration: 14, delay: -2, drift: 18, blur: 0 },
  { left: "8%", size: 6, opacity: 0.48, duration: 19, delay: -9, drift: -22, blur: 1.4 },
  { left: "13%", size: 4, opacity: 0.8, duration: 12, delay: -5, drift: 14, blur: 0.3 },
  { left: "18%", size: 2.5, opacity: 0.65, duration: 17, delay: -12, drift: -12, blur: 0 },
  { left: "23%", size: 5, opacity: 0.58, duration: 15, delay: -1, drift: 26, blur: 1 },
  { left: "28%", size: 3.5, opacity: 0.78, duration: 11, delay: -7, drift: -16, blur: 0.2 },
  { left: "33%", size: 7, opacity: 0.38, duration: 22, delay: -14, drift: 24, blur: 1.8 },
  { left: "38%", size: 3, opacity: 0.75, duration: 13, delay: -4, drift: -10, blur: 0 },
  { left: "43%", size: 4.5, opacity: 0.68, duration: 16, delay: -11, drift: 20, blur: 0.5 },
  { left: "48%", size: 2.5, opacity: 0.6, duration: 18, delay: -6, drift: -18, blur: 0 },
  { left: "53%", size: 5.5, opacity: 0.52, duration: 20, delay: -15, drift: 22, blur: 1.2 },
  { left: "58%", size: 3, opacity: 0.82, duration: 10.5, delay: -3, drift: -14, blur: 0.2 },
  { left: "63%", size: 4, opacity: 0.7, duration: 14.5, delay: -8, drift: 16, blur: 0.4 },
  { left: "68%", size: 6.5, opacity: 0.42, duration: 21, delay: -16, drift: -26, blur: 1.6 },
  { left: "73%", size: 3, opacity: 0.76, duration: 12.5, delay: -2.5, drift: 12, blur: 0 },
  { left: "78%", size: 4.5, opacity: 0.64, duration: 16.5, delay: -10, drift: -20, blur: 0.6 },
  { left: "83%", size: 2.5, opacity: 0.58, duration: 19.5, delay: -13, drift: 15, blur: 0 },
  { left: "88%", size: 5.5, opacity: 0.55, duration: 15.5, delay: -4.5, drift: -22, blur: 1 },
  { left: "93%", size: 3.5, opacity: 0.8, duration: 11.5, delay: -7.5, drift: 14, blur: 0.2 },
  { left: "97%", size: 5, opacity: 0.46, duration: 18.5, delay: -17, drift: -16, blur: 1.1 },
  { left: "6%", size: 3, opacity: 0.62, duration: 17.5, delay: -10.5, drift: 16, blur: 0.2 },
  { left: "26%", size: 4, opacity: 0.74, duration: 13.5, delay: -12.5, drift: -14, blur: 0.3 },
  { left: "51%", size: 3.5, opacity: 0.7, duration: 15, delay: -9.5, drift: 18, blur: 0.2 },
  { left: "76%", size: 3, opacity: 0.78, duration: 11.8, delay: -6.5, drift: -12, blur: 0 },
  { left: "91%", size: 4, opacity: 0.66, duration: 14.8, delay: -1.5, drift: -18, blur: 0.5 },
  { left: "41%", size: 5, opacity: 0.44, duration: 20.5, delay: -3.5, drift: 20, blur: 1.3 },
];

export const ChristmasGlassBackdrop: React.FC = () => {
  return (
    <div className="christmas-glass-backdrop" aria-hidden="true">
      <div className="christmas-glass-glow" />
      <div className="christmas-snow-layer">
        {SNOWFLAKES.map((flake, idx) => (
          <span
            key={idx}
            className="christmas-snowflake"
            style={
              {
                left: flake.left,
                width: `${flake.size}px`,
                height: `${flake.size}px`,
                opacity: flake.opacity,
                filter: flake.blur > 0 ? `blur(${flake.blur}px)` : undefined,
                animationDuration: `${flake.duration}s`,
                animationDelay: `${flake.delay}s`,
                "--snow-drift": `${flake.drift}px`,
              } as React.CSSProperties
            }
          />
        ))}
      </div>
    </div>
  );
};
