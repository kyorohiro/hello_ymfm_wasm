# Tetorica NGP T6W28 Synth

Project slug: `tetorica-ngp-t6w28-synth`.

Serve the repository's docs directory over localhost or HTTPS. AUTO rotates through three tone voices. Noise uses a separate clock. Hold a tone, select Noise and play a second key to hear both. L and R attenuation use codes 0 (loudest) through 15 (mute). Keyboard period uses the played note to set the noise shift clock; the noise's perceived pitch also depends on the shift pattern.

This initial digital model implements latched PSG port writes, shared tone and noise generators, and separate stereo attenuation. Clock and routing references: [MAME NGP driver](https://github.com/mamedev/mame/blob/master/src/mame/snk/ngp.cpp), [MAME T6W28](https://github.com/mamedev/mame/blob/master/src/devices/sound/t6w28.cpp), [Furnace T6W28](https://github.com/tildearrow/furnace/blob/master/doc/7-systems/t6w28.md). The browser renderer uses centered digital levels and integrates square waves over each output sample. Analog output and exact transition timing have not been measured on hardware.

The icon was generated with the built-in image generator using this prompt:

> Square app icon, original Tetorica pocket synthesizer. Close-up front product render of horizontal handheld with blue charcoal shell patterned with fine staggered black dots, round black thumbstick on left, two diagonal black round buttons on right, thick black bezel, muted gray monochrome LCD showing two crisp dark square waves. One tiny red square-wave mark centered directly below LCD. Small white Tetorica wordmark. No other logos. Fill frame, dark graphite background.

Final icon edit (built-in image generator):

> Edit this exact square app icon. On the monochrome LCD add large bold dark pixel lettering reading exactly T6W28, centered and easy to read at app-icon size. Fit one thin square-wave trace above and another below the lettering. Preserve the charcoal dotted case, dark background, joystick, two diagonal buttons, red square-wave emblem and Tetorica wordmark. Same square framing and material finish.
