# Locomotion

In this article we will derive the basic locomotion principles of differential-drive and Ackermann-drive robots, along with their forward and inverse kinematics. We will then generalize these concepts to derive the locomotion principles of a three-wheeled omnidirectional robot, such as LeKiwi.

Locomotion describes how a robotic system moves through its environment in response to its control inputs. For wheeled robots, we are primarily interested in the relationship between the rotational velocities of the individual wheels and the resulting linear and angular velocities of the robot.

We distinguish between two problems:

- **Forward kinematics:** Given the wheel velocities and steering angles, determine the resulting motion of the robot.
- **Inverse kinematics:** Given a desired motion of the robot, determine the wheel velocities and steering angles required to achieve it.

The configuration of a planar mobile robot can be represented by its pose:

$$\mathbf q=\begin{bmatrix}x & y & \theta\end{bmatrix}^{T}$$

where $x,y$ describe its position and $\theta$ describes its orientation. We wil define $\theta$ as the angle from the $X$-axis of the coordinate-frame the robot is in.

## Holonomic and Non-Holonomic Constraints

A holonomic constraint restricts the configurations that a system can assume and can be expressed as a function of its configuration and time:

$$f(\mathbf q,t)=0$$

An example is a train constrained to move along a fixed track.

A non-holonomic constraint restricts the instantaneous motion of a system and cannot be integrated into an equivalent configuration constraint. For example, a conventional wheeled robot cannot move sideways without slipping:

$$-\dot{x}\sin\theta+\dot{y}\cos\theta=0$$

Although a differential-drive robot can eventually reach any pose in an unobstructed planar environment, it cannot move directly in every direction from its current pose.

Omnidirectional robots, on the other hand, can independently control all three planar degrees of freedom: forward translation, lateral translation, and rotation.

In a nutshell holomorphic and non-holomorphic constraints are just the robotics jargon for constraints on configuration dictated by our environment or by robot geometry / components, respectively. 

# Instantaneous Center of Curvature

The instantaneous center of curvature (ICC) is the point about which a rigid body is rotating at a given instant. For a conventional wheeled robot undergoing pure rolling during a turn, the axes of its wheels must intersect at a common ICC. Each wheel follows a circular trajectory around this point, potentially with a different radius and linear velocity.

For any point on the robot, its signed tangential velocity is related to its radius of curvature by:

$$v=\omega R$$

If the robot moves in a straight line, the ICC can be considered to lie at infinity. If the robot rotates about its own center, the ICC coincides with that center.



# Basic Laws of Wheeled Motion

Assuming pure rolling and constant velocities over a time interval $\Delta t$:

$$
\boxed{
\begin{aligned}
\Delta s &= v\Delta t\\
\Delta\theta &= \omega\Delta t\\
v &= \omega R\\
v_w &= r\dot{\phi}
\end{aligned}
}
$$

where:

- $v$ is the linear velocity of the robot.
- $\omega$ is the angular velocity of the robot.
- $R$ is the radius of curvature.
- $r$ is the radius of a wheel.
- $\dot{\phi}$ is the angular velocity of a wheel.

These are kinematic equations: we are neglecting acceleration, inertia, frictional losses, and wheel slippage.

# Two-Wheeled Robot (Differential Drive)

A differential-drive robot consists of two independently actuated wheels connected along a common axis. A passive caster wheel is often used to maintain balance.

The motion of the robot is determined by the relative velocities of its two wheels:

- $v_l=v_r$: Straight-line motion.
- $v_l\neq v_r$: Motion along a circular arc, including rotation in place.
- $v_l=-v_r$: Rotation in place.
- $v_l=0$ or $v_r=0$: Rotation about the stationary wheel.

## Forward Kinematics

Let:

- $v_l,v_r$ be the linear velocities of the left and right wheels.
- $L$ be the distance between the wheels.
- $R$ be the signed distance from the midpoint of the axle to the ICC.
- $v,\omega$ be the linear and angular velocities of the robot.

Since both wheels rotate around the same ICC, they share the same angular velocity about that point. Using $v=\omega R$, we obtain:

$$
v_l=\omega\left(R-\frac{L}{2}\right)
$$

$$
v_r=\omega\left(R+\frac{L}{2}\right)
$$

Subtracting the two equations gives:

$$
v_r-v_l=\omega L
$$

Therefore, the angular velocity of the robot is:

$$
\boxed{\omega=\frac{v_r-v_l}{L}}
$$

Adding the original equations gives:

$$
v_r+v_l=2\omega R=2v
$$

Therefore, the linear velocity of the robot is:

$$
\boxed{v=\frac{v_r+v_l}{2}}
$$

Using $R=v/\omega$, we can also obtain the radius of curvature:

$$
\boxed{
R=\frac{L}{2}\frac{v_r+v_l}{v_r-v_l}
}
$$

The radius expression applies when $v_r\neq v_l$.

We can express the forward kinematics in matrix form:

$$
\boxed{
\begin{bmatrix}
v\\
\omega
\end{bmatrix}
=
\begin{bmatrix}
\frac12&\frac12\\
-\frac1L&\frac1L
\end{bmatrix}
\begin{bmatrix}
v_l\\
v_r
\end{bmatrix}
}
$$

### Estimating the Robot's Pose

Given the robot's current orientation $\theta$, we can express its motion in the global coordinate frame:

$$
\boxed{
\begin{aligned}
\dot{x}&=v\cos\theta\\
\dot{y}&=v\sin\theta\\
\dot{\theta}&=\omega
\end{aligned}
}
$$

The coordinates of the ICC in the global coordinate frame can be expressed as:

$$
\begin{aligned}
x_{ICC}&=x-R\sin\theta\\
y_{ICC}&=y+R\cos\theta
\end{aligned}
$$

For constant wheel velocities over a time interval $\Delta t$, the robot follows a circular arc. Integrating the above equations gives, for $\omega\neq 0$:

$$
\begin{aligned}
x_{t+1}&=x_t+R[\sin(\theta_t+\omega\Delta t)-\sin\theta_t]\\
y_{t+1}&=y_t-R[\cos(\theta_t+\omega\Delta t)-\cos\theta_t]\\
\theta_{t+1}&=\theta_t+\omega\Delta t
\end{aligned}
$$

For straight-line motion, where $\omega=0$:

$$
\begin{aligned}
x_{t+1}&=x_t+v\Delta t\cos\theta_t\\
y_{t+1}&=y_t+v\Delta t\sin\theta_t\\
\theta_{t+1}&=\theta_t
\end{aligned}
$$

## Inverse Kinematics

Given a desired linear velocity $v$ and angular velocity $\omega$, we can rearrange our forward kinematics equations to obtain the required wheel velocities:

$$
\boxed{
\begin{aligned}
v_l&=v-\frac{\omega L}{2}\\
v_r&=v+\frac{\omega L}{2}
\end{aligned}
}
$$

In matrix form:

$$
\boxed{
\begin{bmatrix}
v_l\\
v_r
\end{bmatrix}
=
\begin{bmatrix}
1&-\frac{L}{2}\\
1&\frac{L}{2}
\end{bmatrix}
\begin{bmatrix}
v\\
\omega
\end{bmatrix}
}
$$

Dividing by the wheel radius $r$ gives the angular velocities required from the wheels:

$$
\begin{aligned}
\dot{\phi}_l&=\frac{v_l}{r}\\
\dot{\phi}_r&=\frac{v_r}{r}
\end{aligned}
$$

# Ackermann (Car-like) Drive

Unlike differential-drive robots, Ackermann-drive robots turn by changing the steering angles of their front wheels rather than independently controlling the velocities of their left and right wheels.

To prevent lateral slipping, the inner and outer front wheels must have different steering angles such that all four wheel axes intersect at the same ICC.

To simplify our analysis, we approximate the Ackermann drive using a **bicycle model**, replacing the two rear wheels with one fixed virtual wheel and the two front wheels with one steerable virtual wheel.

## Forward Kinematics

Let:

- $d$ be the distance between the front and rear axles (wheelbase).
- $L$ be the distance between the left and right wheels (track width).
- $\delta$ be the steering angle of the virtual front wheel.
- $R$ be the radius of curvature measured from the midpoint of the rear axle.

Using the geometry of the bicycle model:

$$
\tan\delta=\frac{d}{R}
$$

Therefore:

$$
\boxed{R=\frac{d}{\tan\delta}}
$$

Using the relationship between linear and angular velocity, $\omega=v/R$, we obtain:

$$
\boxed{\omega=\frac{v}{d}\tan\delta}
$$

Taking the midpoint of the rear axle as the robot's reference point, its motion in the global coordinate frame is given by:

$$
\boxed{
\begin{aligned}
\dot{x}&=v\cos\theta\\
\dot{y}&=v\sin\theta\\
\dot{\theta}&=\frac{v}{d}\tan\delta
\end{aligned}
}
$$

The same pose integration equations derived for differential-drive robots can now be applied.

## Inverse Kinematics

Given a desired linear velocity $v$ and angular velocity $\omega$, we can determine the required virtual steering angle for $v\neq 0$:

$$
\boxed{
\delta=\arctan\left(\frac{d\omega}{v}\right)
}
$$

However, the physical front wheels follow circles of different radii. For an ordinary turn with positive radius $R>L/2$, the distances from the ICC along the rear axle corresponding to the inner and outer wheels are:

$$
\begin{aligned}
R_i&=R-\frac{L}{2}\\
R_o&=R+\frac{L}{2}
\end{aligned}
$$

Using the same geometric relationship derived for the virtual wheel, we obtain:

$$
\boxed{
\begin{aligned}
\delta_i&=\arctan\left(\frac{d}{R-L/2}\right)\\
\delta_o&=\arctan\left(\frac{d}{R+L/2}\right)
\end{aligned}
}
$$

Notice that the inner wheel has a greater steering angle than the outer wheel:

$$
\delta_i>\delta_o
$$

In conventional cars, this relationship is approximately enforced mechanically through the Ackermann steering linkage.

Unlike differential-drive robots, Ackermann-drive robots cannot rotate in place. Their minimum turning radius, measured at the midpoint of the rear axle, is determined by their wheelbase and maximum virtual steering angle:

$$
\boxed{
R_{\min}=\frac{d}{\tan\delta_{\max}}
}
$$

# LeKiwi

LeKiwi uses three independently actuated omni-wheels arranged at 120-degree intervals. This configuration allows the robot to translate in any direction independently of its orientation.

Unlike the previously discussed drives, LeKiwi can independently control all three components of its planar velocity:

$$
\mathbf v=
\begin{bmatrix}
v_x\\
v_y\\
\omega
\end{bmatrix}
$$

## Omni-wheels and Mecanum Wheels

Both types of wheels consist of a motorized main wheel surrounded by smaller passive rollers. These rollers introduce an additional direction of motion without requiring the main wheel to slip.

- **Omni-wheels:** The passive rollers allow movement parallel to the main wheel's axle. The motor drives the wheel perpendicular to its axle, while the rollers allow passive lateral motion.
- **Mecanum wheels:** The passive rollers are typically arranged at a 45-degree angle. The arrangement produces diagonal traction directions, which can be combined to generate longitudinal, lateral, and rotational motion.

While Mecanum-drive robots typically use four wheels, LeKiwi uses three omni-wheels. Both configurations can independently control all three planar degrees of freedom.

## Inverse Kinematics

Instead of deriving motion using the ICC, we can describe the contribution of each wheel through vector projections.

Let:

- $D$ be the distance between each wheel and the center of the robot.
- $r$ be the radius of each wheel.
- $\alpha_i$ be the angular position of wheel $i$ relative to the robot's local $x$-axis.
- $v_i$ be the linear velocity of wheel $i$ along its driven direction.

We define the angular positions of the three wheels as:

$$
\alpha_1=0^\circ,\quad
\alpha_2=120^\circ,\quad
\alpha_3=240^\circ
$$

The position of wheel $i$ relative to the center of the robot is:

$$
\mathbf p_i=
D\begin{bmatrix}
\cos\alpha_i\\
\sin\alpha_i
\end{bmatrix}
$$

Since each wheel's driven direction is tangential to the robot, we can define a unit vector describing this direction:

$$
\mathbf t_i=
\begin{bmatrix}
-\sin\alpha_i\\
\cos\alpha_i
\end{bmatrix}
$$

The robot's translation contributes a velocity along the driven direction of the wheel given by the dot product:

$$
v_{i,\text{trans}}=
\mathbf t_i^T
\begin{bmatrix}
v_x\\
v_y
\end{bmatrix}
$$

Expanding the dot product:

$$
v_{i,\text{trans}}=
-v_x\sin\alpha_i+v_y\cos\alpha_i
$$

Since each wheel is located at distance $D$ from the center of the robot, the rotational contribution is:

$$
v_{i,\text{rot}}=D\omega
$$

Combining the translational and rotational components:

$$
\boxed{
v_i=-v_x\sin\alpha_i+v_y\cos\alpha_i+D\omega
}
$$

Substituting the three wheel angles:

$$
\begin{aligned}
v_1&=v_y+D\omega\\
v_2&=-\frac{\sqrt3}{2}v_x-\frac12v_y+D\omega\\
v_3&=\frac{\sqrt3}{2}v_x-\frac12v_y+D\omega
\end{aligned}
$$

We can express the inverse kinematics in matrix form:

$$
\boxed{
\begin{bmatrix}
v_1\\
v_2\\
v_3
\end{bmatrix}
=
\begin{bmatrix}
0&1&D\\
-\frac{\sqrt3}{2}&-\frac12&D\\
\frac{\sqrt3}{2}&-\frac12&D
\end{bmatrix}
\begin{bmatrix}
v_x\\
v_y\\
\omega
\end{bmatrix}
}
$$

Dividing by the wheel radius, we obtain the angular velocities of the individual wheels:

$$
\boxed{
\begin{bmatrix}
\dot{\phi}_1\\
\dot{\phi}_2\\
\dot{\phi}_3
\end{bmatrix}
=
\frac{1}{r}
\begin{bmatrix}
0&1&D\\
-\frac{\sqrt3}{2}&-\frac12&D\\
\frac{\sqrt3}{2}&-\frac12&D
\end{bmatrix}
\begin{bmatrix}
v_x\\
v_y\\
\omega
\end{bmatrix}
}
$$

## Forward Kinematics

Let us denote the inverse kinematics matrix as $J$:

$$
J=
\begin{bmatrix}
0&1&D\\
-\frac{\sqrt3}{2}&-\frac12&D\\
\frac{\sqrt3}{2}&-\frac12&D
\end{bmatrix}
$$

Since $J$ is invertible for $D>0$, we can obtain the robot's velocity directly from its individual wheel velocities:

$$
\mathbf v=
J^{-1}
\begin{bmatrix}
v_1\\
v_2\\
v_3
\end{bmatrix}
$$

Computing the inverse gives:

$$
\boxed{
\begin{bmatrix}
v_x\\
v_y\\
\omega
\end{bmatrix}
=
\begin{bmatrix}
0&-\frac1{\sqrt3}&\frac1{\sqrt3}\\
\frac23&-\frac13&-\frac13\\
\frac1{3D}&\frac1{3D}&\frac1{3D}
\end{bmatrix}
\begin{bmatrix}
v_1\\
v_2\\
v_3
\end{bmatrix}
}
$$

Equivalently:

$$
\boxed{
\begin{aligned}
v_x&=\frac{v_3-v_2}{\sqrt3}\\
v_y&=\frac{2v_1-v_2-v_3}{3}\\
\omega&=\frac{v_1+v_2+v_3}{3D}
\end{aligned}
}
$$

### Special Cases

Using the inverse kinematics equations, we can observe how different combinations of wheel velocities produce different types of motion.

**Translation along the $x$-axis:**

$$
\begin{bmatrix}
v_1\\v_2\\v_3
\end{bmatrix}
=
v_x
\begin{bmatrix}
0\\
-\frac{\sqrt3}{2}\\
\frac{\sqrt3}{2}
\end{bmatrix}
$$

**Translation along the $y$-axis:**

$$
\begin{bmatrix}
v_1\\v_2\\v_3
\end{bmatrix}
=
v_y
\begin{bmatrix}
1\\
-\frac12\\
-\frac12
\end{bmatrix}
$$

**Rotation in place:**

$$
\begin{bmatrix}
v_1\\v_2\\v_3
\end{bmatrix}
=
D\omega
\begin{bmatrix}
1\\1\\1
\end{bmatrix}
$$

Since the kinematic model is linear in the body-frame velocity, we can combine these three types of motion through superposition.

### Estimating the Robot's Pose

Since LeKiwi can move laterally, we must account for both local translational velocities when transforming its motion into the global coordinate frame.

Using a rotation matrix:

$$
\begin{bmatrix}
\dot{x}\\
\dot{y}
\end{bmatrix}
=
\begin{bmatrix}
\cos\theta&-\sin\theta\\
\sin\theta&\cos\theta
\end{bmatrix}
\begin{bmatrix}
v_x\\
v_y
\end{bmatrix}
$$

Including the angular velocity, we obtain:

$$
\boxed{
\begin{bmatrix}
\dot{x}\\
\dot{y}\\
\dot{\theta}
\end{bmatrix}
=
\begin{bmatrix}
\cos\theta&-\sin\theta&0\\
\sin\theta&\cos\theta&0\\
0&0&1
\end{bmatrix}
\begin{bmatrix}
v_x\\
v_y\\
\omega
\end{bmatrix}
}
$$

We can then numerically integrate these velocities over small time intervals using Euler integration:

$$
\begin{aligned}
x_{t+1}&=x_t+(v_x\cos\theta_t-v_y\sin\theta_t)\Delta t\\
y_{t+1}&=y_t+(v_x\sin\theta_t+v_y\cos\theta_t)\Delta t\\
\theta_{t+1}&=\theta_t+\omega\Delta t
\end{aligned}
$$

# Dead Reckoning and Odometry

Using the kinematic models derived above, we can estimate the movement of a robot over time.

**Dead reckoning** is the process of estimating the current pose of a robot based on its previous pose and estimated motion over time.

**Wheel odometry** is a form of dead reckoning in which we measure the actual rotation of the wheels using encoders and apply forward kinematics to estimate the movement of the robot. Alternatively, we can estimate movement directly from the commanded wheel velocities, although this does not account for discrepancies between commanded and actual motion.

In general, given a kinematic model $f$ and control inputs $\mathbf u_t$, we can approximate the evolution of the robot's pose as:

$$
\mathbf q_{t+1}=\mathbf q_t+f(\mathbf q_t,\mathbf u_t)\Delta t
$$

Both approaches accumulate errors over time due to wheel slippage, measurement noise, and inaccuracies in the robot's kinematic model. This accumulated error is known as drift.

In SLAM, odometry provides an initial prediction of the robot's pose, which can subsequently be corrected using observations from external sensors such as cameras and LiDAR.

---

*Notes:* The inverse kinematics and LeKiwi derivations extend the original lecture material. The LeKiwi matrices assume an ideal symmetric wheel arrangement; wheel numbering, motor rotation signs, and physical dimensions must be matched to the actual robot. The lecture's verbal reversal of the inner and outer Ackermann steering angles has also been corrected.
