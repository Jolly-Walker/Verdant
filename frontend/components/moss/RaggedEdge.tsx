/** The filter behind `.hollow` in globals.css: the edge of a hollow wanders like ground, not a card. */
export function RaggedEdge() {
  return (
    <svg aria-hidden="true" width="0" height="0" className="absolute">
      <filter
        id="ragged-edge"
        x="-5%"
        y="-5%"
        width="110%"
        height="110%"
        colorInterpolationFilters="sRGB"
      >
        <feTurbulence type="fractalNoise" baseFrequency="0.009" numOctaves="1" seed="4" />
        <feDisplacementMap
          in="SourceGraphic"
          scale="30"
          xChannelSelector="R"
          yChannelSelector="G"
        />
      </filter>
    </svg>
  );
}
