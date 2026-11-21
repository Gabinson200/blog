

In this article I want to explore the types of servos, their internal mechanism, electronics, and how to communicate with them.


# Types of Servos

Servos are usually told apart along two separate axes: how the internal electronics drive the motor (analog vs digital) and how you send commands to the servo (PWM vs serial bus). These two choices are independent: a digital servo may use either PWM or a serial bus, though serial bus servos are almost always digital.

## Analog vs Digital

Both types work the same way at a high level. The control board compares where the output shaft is based on a reading from a position sensor, with where it's supposed to be, and drives the motor to close the gap. The difference is how this position is communicated.

- **Analog** servos use a dedicated chip that sends power pulses to the motor about 50 times per second (matching the 50 Hz control signal). When the error is small, the drive is weak, so the servo feels a bit "soft" around its target.
- **Digital** servos use a microcontroller that runs the control loop and drives the motor at around 300 Hz or more. Small errors get corrected quickly and with full force, giving a faster, stiffer response. Because the loop is software, its parameters can be reprogrammed.

Analog:
- cheaper
- lower power draw, especially while holding a position
- quieter at rest

Digital:
- faster response
- stronger holding torque (more resistance to being pushed off position)
- better resolution
- minimal deadband
- programmable
- higher current draw, and often an audible whine while holding

## PWM vs Serial Bus

- **PWM** servos have three wires (ground, power, signal) and each one needs its own signal line. The width of a repeating pulse, typically 1.0 to 2.0 ms every 20 ms, sets the target angle, or the speed and direction for continuous servos. Communication is one-way: you can send a command, but the servo can't reply back with where it actually is.

- **Serial bus** servos share a single data line using a UART-like protocol. Each servo has a unique ID, so many can be daisy-chained on one cable. Commands are sent as small data packets, and the servo can report back its position, speed, load, voltage, and temperature. They often support extra modes such as continuous (wheel) rotation or multi-turn.

More on both in the [communication](#communication) section.

## Key Servo Attributes

- Rotational Range: the possible angles the servo can rotate to, usually $180^\circ$, $270^\circ$, or a full $360^\circ$ with position feedback. Continuous rotation servos are different: no position control and the signal sets speed and direction.

- Torque: the rotational force $T = F \times d \times \sin(\theta)$ the servo can exert, where $d$ is the length of the lever arm and $\theta$ is the angle of the applied force from the lever arm. This is why, when you push or pull on a wrench, it's best to use a longer handle and apply the force perpendicular to it. Servo datasheets usually list stall torque, the maximum torque at zero speed, which is much higher than what the servo can sustain continuously. Hobby specs are typically in kg·cm ($1 \text{ kg·cm} \approx 0.098 \text{ N·m}$) and quoted at a specific voltage.

- Speed: how fast the servo can rotate, usually given as the time to complete a $60^\circ$ rotation. For hobby servos this is usually between 0.05 and 0.22 seconds. To convert to RPM: $\text{RPM} = 10 / t_{60}$.

- Voltage and Current: the driving voltage is usually 4.8 to 6 VDC for standard servos, and up to 8.4 VDC for "HV" (high-voltage) servos. Serial bus servos often run at 7.4 or 12 VDC. The control signal is typically 3.3 to 5 V logic. Current draw spikes under load and can reach several amps at stall, so servos should have their own power supply.

- Motor type: cored, coreless, or brushless.
  - **Cored:** the standard, cheapest design. Copper windings are wrapped around a heavy iron core that spins inside fixed magnets. The heavy rotor accelerates slowly, and the magnetic pull on the iron causes slight *cogging* (a notchy, uneven feel at low speed).
  - **Coreless:** the iron core is removed, leaving a lightweight, self-supporting basket of windings. The low rotor mass gives faster acceleration, smoother motion, better efficiency, and more precise centering. The trade-off is higher cost and less ability to shed heat.
  - **Brushless:** the windings stay fixed and the magnets spin. Commutation is done electronically instead of through carbon brushes rubbing on the rotor. This gives the highest efficiency, power, and lifespan (no brushes to wear out), but it needs more complex drive electronics and costs the most.


Additional attributes: gear material (nylon, metal, titanium), bearings vs bushings, position sensor (potentiometer vs magnetic encoder), double axis (a second output shaft opposite the main one for mounting), waterproofing (IP rating).


# Mechanism

The main mechanical parts in a servo is the motor and a collection of gears that reduce the speed of the motor output and convert it into additional torque. If a gear with 10 teeth drives a larger gear with 40 teeth that results in a reduction 4x reduction in the angular speed and a proportional 4x increase in output torque. Several of these reductions can be chained together for a multiplicative effect. For example a four-stage gearbox with a 4:1 reduction at every stage produces a total reduction of $4^4=256:1$. Note, at every stage the direction of the output rotation is reversed so if you want the output rotation to be the same direction as the input then you will need an even number of stages, to have it move in reverse use an odd number of stages.

In most servos the gears are either made out of plastic or metal. the plastic ones can wear out and strip more easily but they are also cheaper. it is also common for servos to use a combination of the two.

<iframe
  src="./content/hardware/Servos/servo_explorer.html"
  width="100%"
  height="720"
  scrolling="no"
  loading="lazy"
  title="Interactive 3D servo explorer"
  style="
    display: block;
    width: 100%;
    border: none;
    overflow: hidden;
    border-radius: 12px;
    margin: 20px 0;
  ">
</iframe>



# Circuitry

- Position sensor: potentiometer or magnetic encoder.
  - **Potentiometer:** a variable resistor connected to the output shaft. As the shaft turns, a wiper slides along a resistive track and the output voltage changes in step with the angle. It's cheap and simple, but the physical contact wears out over time and gets noisier, which causes jitter. It's also limited to about $180^\circ$–$270^\circ$ of travel.
  - **Magnetic encoder:** a small magnet on the output shaft is read by a Hall-effect sensor chip. Since nothing touches, it doesn't wear out, it stays accurate over its lifetime, and it can measure a full $360^\circ$ (or count multiple turns). A 12-bit encoder divides one rotation into 4096 steps, about $0.088^\circ$ each. It's more expensive and mostly found in digital and serial bus servos.


## Closed-Loop control and PID

When the position sensor gets a reading $\theta(t)$ that is different from the target position $\theta_t(t)$ then the error $e(t)$ can simply be calculated as: $e(t) = \theta_t(t) - \theta(t)$. We can then use this error to command the motor to drive in proportion to that error: $u(t)=K_p e(t)$, where $K_p$ is the proportional gain. This means when the error is low we only adjust our position little bt while if its large we can safely reposition at a faster speed. But this means that when the error is too small we may never reach the desired position because the command to move approaches zero. Converselly, if the error is too large the command might overshoot the target position and lead to oscillations.

This is why most servos use some version of PID control:

$$u(t)=K_pe(t)+K_i \int_0^t e(\tau)d\tau + K_d \frac{de(t)}{dt}$$

where:
- $K_p$ is the previously discussed proportional term
- $K_i$ is the Integral term which helps account for oscillations
- $K_d$ is the derivative term which is proportional to the derivative ie. change in the error, this help account for overshoots.

All these terms can be tuned. Furthermore not all servos use full PID some only use the integral or derivative term while others use more elaborate control schemes.


## Motor Drivers and H-bridges



For digital servos this allows the user to define and control the:
- deadband width
- rotation span
- direction of rotation
- center point
- speed
- default position
- holding torque





# Communication



## PWM

Different servos use different pulse width to encode different angles. For continuous servos the pulse width determine the direction and speed of rotation. 


## Serial


# Additional Attachments

- brackets
- horns
- control wires
- servo testers