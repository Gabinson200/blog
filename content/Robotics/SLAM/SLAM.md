# SLAM (this is from my home laptop)



Before SLAM lets learn about occupancy maps.


# Occupancy Maps

## Definitions

Notation Index:
- $m$ - map of our environment
- $m^*$ - the most likely map given our sensor data
- $u$ - command given to the robot
- $z$ - our observation of the world
- $x$ - our position in space, this can include location, orientation, and the pose of our robot

All of the above variables can take on different values at different times which we will denote with a subscript $t$. ex: $x_t$ is our position at time $t$.


**Features** are the elements in our observations which could be used to find our position. These features are often points of interest gathered from our sensors, but they can also be:
- geometric features: points, corners edges, and planes
- visual features: colors, textures, keypoints, or edge descriptors.
- semantic features: high-level objects such as a sign, door, floor or geographic feature. (think of sailors using islands to approximate their location)
- artificial features: fiducial markers, NFC, or other signals.

Then we can define our map as a set of features.

(I know these definitions are quite abstract but its good to stay at this level of abstraction for now so we don't get bogged down in particular sensor types and capabilities.)

## Problem Statement

Broadly our goal is to then compute the most likely map given a set of observed features and our previous commands:
$$m^* = argmax_m P(m|u_1, z_1 ... u_t, z_t)$$

For now we will assume that we know our position in space so our goal becomes:
$$m^* = argmax_m P(m|x_1, z_1 ... x_t, z_t)$$

In this article we will focus on grid maps, where the map is a discretized set of cells, this can be in 1, 2, or 3D, where each cell is assumed to be occupied or free. In the 2D case we use pixels to represent the map and in 3D we use voxels. 

the other simplifying assumptions we will make are as follows:
1. Each cell is a binary random variable representing the probability of being occupied or not. In the real world the space can only be occupied or free but we can still assign a fractional probability to each cell based on our observations. ex. if we have no occupancy probability knowledge for a cell we can say $p(m_i)=0.5$.
This assumption also means that $P(m_i = occupied) = p(m_i)$ and the $P(m_i = free) = 1-p(m_i) = p(!m_i)$
2. The world is **static** at the time of each observation. This does not mean that the world cannot change only that at each observation each cell is either occupied or free. 
3. The cells are independent of each other. 

We can say that the probability of a given map is a joint distribution of the probabilities of each cell:
$$p(m) = p(m_1, m_2, m_N)$$
which can be simplified using assumption 3. to: 
$$p(m) = \prod_i p(m_i)$$
since each cell is independent of each other.

## Estimating a map form data

Given our sensor data and positions we can say that the probability of a map is the product of the occupancy probabilities of our cells:
$$p(m|z_{1:t}, x_{1:t}) = \prod_i p(m_i|z_{1:t}, x_{1:t})$$

Using a static state binary Bayes filter we can rewrite the probability of a single cell $m_i$ as:

$$p(m_i|z_{1:t}, x_{1:t}) = \frac{p(z_t |m_i, z_{1:t-1}, x_{1:t}) p(m_i | z_{1:t-1}, x_{1:t})}
                                                {p(z_t |z_{1:t-1}, x_{1:t})}
$$

- $p(z_t |m_i, z_{1:t-1}, x_{1:t})$ : the probability of our current observation given our map, previous observations, and previous locations including our current location.

- $p(m_i | z_{1:t-1}, x_{1:t})$ : probability of the cell being occupied given our previous observations and previous locations including our current location.

- $p(z_t |z_{1:t-1}, x_{1:t})$ : probability of our current observation given our previous observations and previous locations including our current location.

I know this is a bit verbose but its worth breaking down what each term exactly means as we will be simplifying this expression based on our assumptions.

Now using our (Markov) assumption that each cell's occupancy probability is independent of its previous occupancy probability we can simplify to:

$$p(m_i|z_{1:t}, x_{1:t}) = \frac{p(z_t |m_i, x_t) p(m_i | z_{1:t-1}, x_{1:t-1})}
                                                {p(z_t |z_{1:t-1}, x_{1:t})}
$$

- $p(z_t |m_i, x_t)$ : reduces to this term because our previous observations and positions should not impact our current one. The observation still depend on our current position.

- $p(m_i | z_{1:t-1}, x_{1:t-1})$ : reduces to this term since the new position should not impact the occupancy probability of a cell. (this might not be the case in real life as the new position of the robot might make the cells the robot is physically located in occupied, but this is an independence assumption that we will make here)

We then once again apply Bayes rule to rewrite the first term:

$$p(z_t | m_i, x_t) = \frac{p(m_i | z_t, x_t) p(z_t | x_t)}{p(m_i | x_t)}$$

which when substituted back into our equation gives:

$$p(m_i|z_{1:t}, x_{1:t}) = \frac{p(m_i | z_t, x_t) p(z_t | x_t) p(m_i | z_{1:t-1}, x_{1:t-1})}
                                                {p(m_i | x_t) p(z_t |z_{1:t-1}, x_{1:t})}
$$

- $p(m_i | z_t, x_t)$ : probability of a cell being occupied given the current observation and position.

-  $p(z_t | x_t)$ : probability of our current observation given our current position. (A tricky term to estimate)

- $p(m_i | z_{1:t-1}, x_{1:t-1})$ : probability of a cell being occupied given the past observations and positions.

- $p(m_i | x_t)$ : probability of a cell being occupied given the current position. (Also a tricky term to estimate). 

- $p(z_t |z_{1:t-1}, x_{1:t})$ : probability of our current observation given our previous observations and position

We can simplify $p(m_i | x_t)$ to $p(m_i)$ since it does not factor in any observations and as we have previously said the position of the should not impact hte occupancy of a cell unless it is physically located on it. So the term just encodes some prior probability of a cell being occupied or not, which could be useful if we know for that in our environment some cells are more likely to be occupied or not.

This leaves us with the equation:

$$p(m_i|z_{1:t}, x_{1:t}) = \frac{p(m_i | z_t, x_t) p(z_t | x_t) p(m_i | z_{1:t-1}, x_{1:t-1})}
                                                {p(m_i) p(z_t |z_{1:t-1}, x_{1:t})}
$$

We can then write this same equation but for the probability of a cell being free:

$$p(!m_i|z_{1:t}, x_{1:t}) = \frac{p(!m_i | z_t, x_t) p(z_t | x_t) p(!m_i | z_{1:t-1}, x_{1:t-1})}
                                                {p(!m_i) p(z_t |z_{1:t-1}, x_{1:t})}
$$

Then we write the odds of a cell being occupied to being free as:

$$\frac{p(m_i|z_{1:t}, x_{1:t})}{p(!m_i|z_{1:t}, x_{1:t})}$$ 

which cancels out all the terms that are not dependent on $m_i$ or $!m_i$, thus:

$$\frac{p(m_i|z_{1:t}, x_{1:t})}{p(!m_i|z_{1:t}, x_{1:t})} =
 \frac{\frac{p(m_i | z_t, x_t) p(m_i | z_{1:t-1}, x_{1:t-1})}
                                                {p(m_i)}}{\frac{p(!m_i | z_t, x_t) p(!m_i | z_{1:t-1}, x_{1:t-1})}
                                                {p(!m_i)}}$$

Rearranging, regrouping and applying $p(!m_i) = 1-p(m_i)$ yields:

$$\frac{p(m_i | z_t, x_t)}{1-p(m_i | z_t, x_t)} \frac{p(m_i | z_{1:t-1}, x_{1:t-1})}{1-p(m_i | z_{1:t-1}, x_{1:t-1})} \frac{1-p(m_i)}{p(m_i)}$$

- $\frac{p(m_i | z_t, x_t)}{1-p(m_i | z_t, x_t)}$ : is the odds of a cell being occupied given the current observation and position.

- $\frac{p(m_i | z_{1:t-1}, x_{1:t-1})}{1-p(m_i | z_{1:t-1}, x_{1:t-1})}$ : is the recursive term, similar to the previous one but for all the previous observations and positions.

- $\frac{1-p(m_i)}{p(m_i)}$ : is the prior odds of the cell being free over being occupied.

The cool thing about odds, especially binary odds is that we can turn the ratio into a probability:

$$Odds(x) = \frac{p(x)}{1-p(x)} \rightarrow p(x) = Odds(x) - Odds(x)p(x) \rightarrow p(x) = \frac{Odds(x)}{1+Odds(x)}$$ 

or equivalently:

$$p(x) = \frac{1}{1+\frac{1}{Odds(x)}}$$

So using $p(x) = [1+Odds(x)^{-1}]^{-1}$

We can rewrite:

$$\frac{p(m_i|z_{1:t}, x_{1:t})}{p(!m_i|z_{1:t}, x_{1:t})} = \frac{p(m_i | z_t, x_t)}{1-p(m_i | z_t, x_t)} \frac{p(m_i | z_{1:t-1}, x_{1:t-1})}{1-p(m_i | z_{1:t-1}, x_{1:t-1})} \frac{1-p(m_i)}{p(m_i)}$$

as

$$p(m_i | z_{1:t}, x_{1:t}) = 

[1+\frac{1-p(m_i | z_t, x_t)}{p(m_i | z_t, x_t)}
\frac{1-p(m_i | z_{1:t-1}, x_{1:t-1})}{p(m_i | z_{1:t-1}, x_{1:t-1})}
\frac{p(m_i)}{1-p(m_i)}]^{-1}
$$

This is our final occupancy probability, it is somewhat unwieldy, but it really is just 3 odds based on our current and past observations and positions and a prior off of being occupied.


## Log Odds

In practice we perform the log odds since maximizing the log odds is the same as maximizing the odds and thus probability, with the benefit that it turns the multiplications into additions. 

$$l(x) = log \frac{p(x)}{1-p(x)}$$

and we can convert back using:

$$p(x) = 1-\frac{1}{1+exp( l(x))}$$

Using this log odds notation we can write:

$$l(m_i | z_{1:t}, x_{1:t}) = l(m_i | z_t, x_t) + l(m_i |  z_{1:t-1}, x_{1:t-1}) - l(m_i)$$

- $ l(m_i | z_t, x_t)$ : inverse sensor term
- $l(m_i |  z_{1:t-1}, x_{1:t-1})$ : recursive term
- $l(m_i)$ : prior

or in short:

$$l_{t,i} = inv. sensor model(m_i, x_t, z_t) + l_{t-1, i}-l_0$$

Programmatically this means that each cell can be updated by adding a value based on the current observations and subtract a constant value. 

Algorithm: Occupancy Grid Mapping

```
Input:
    M       : grid map
    p_0     : prior occupancy probability
    x[1:T]  : sequence of robot poses
    z[1:T]  : sequence of sensor observations

Output:
    M       : updated occupancy map

l_0 = log(p_0 / (1 - p_0))

# Initialize the map
for each cell m_i in M:
    l[i] = l_0

# Update the map
for t = 1 to T:
    for each cell m_i in M:
        if m_i is within the observable region of z[t]:
            l[i] = l[i] + inverse_sensor_model(m_i, x[t], z[t]) - l_0

# Convert log odds back to probabilities
for each cell m_i in M:
    M[i] = 1 - 1 / (1 + exp(l[i]))

return M
```

## Inverse Sensor Model

## Inverse Sensor Model

The only term in our occupancy mapping algorithm that we have not yet
defined is the inverse sensor model:

$$l(m_i | z_t, x_t)$$

It is called an inverse sensor model because instead of estimating the
probability of an observation given the state of our environment,
$p(z_t | m_i, x_t)$, we estimate the probability of the state of our
environment given an observation, $p(m_i | z_t, x_t)$.

The implementation of the inverse sensor model depends on the type of
sensor we are using. For example, if we are using a LiDAR sensor, each
measurement gives us the distance to an obstacle along a particular
direction. Using our robot's position and orientation, we can project
these measurements onto our map and categorize our cells into three groups:

- **Free:** cells along the ray between the sensor and the observed obstacle.
- **Occupied:** cells containing the endpoints of rays that detected obstacles.
- **Unobserved:** cells outside of the observed region or behind obstacles,
  for which our current observation provides no information.

Since our sensor measurements are not perfect, we do not want to assign
probabilities of 0 or 1 to our cells. Instead, we define two parameters,
$p_{free}$ and $p_{occupied}$, which encode how confident we are in our
observations.

We can then define a simple inverse sensor model as:

$$
p(m_i | z_t, x_t) =
\begin{cases}
p_{occupied} & \text{if the cell is observed as occupied} \\
p_{free} & \text{if the cell is observed as free} \\
p_0 & \text{otherwise}
\end{cases}
$$

For simplicity, we can assign the following values to our parameters:

$$p_{occupied} = 0.7$$

$$p_{free} = 0.3$$

$$p_0 = 0.5$$

These are parameters of our inverse sensor model and can be adjusted based
on the accuracy and reliability of our sensor. A more sophisticated inverse
sensor model could assign different probabilities based on the distance,
angle, and uncertainty of each measurement.

Since our occupancy mapping algorithm operates on log odds, we convert
these probabilities before returning them.

### Pseudocode

```
function inverse_sensor_model(m_i, x_t, z_t):

    p_free = 0.3
    p_occupied = 0.7
    p_0 = 0.5

    rays = project_observation(z_t, x_t)

    # Check if the cell is occupied
    for each ray in rays:
        if ray detects an obstacle:
            if m_i contains ray.endpoint:
                return log(p_occupied / (1 - p_occupied))

    # Check if the cell is free
    for each ray in rays:
        if m_i intersects the ray before its endpoint:
            return log(p_free / (1 - p_free))

    # The cell was not observed
    return log(p_0 / (1 - p_0))
```

The project_observation function transforms our sensor measurements from
the sensor's coordinate system into the coordinate system of our map
using the robot's current pose.

We check for occupied cells before checking for free cells so that if
multiple rays intersect the same cell, an obstacle detection takes
precedence over a free-space observation. This is a simplifying design
choice for our inverse sensor model.

Using our previously defined probabilities, the inverse sensor model
returns the following values:

$$
l(m_i | z_t, x_t) =
\begin{cases}
+0.847 & \text{if occupied} \\
-0.847 & \text{if free} \\
0 & \text{if unobserved}
\end{cases}
$$

Recall our occupancy update equation:

$$l_{t,i} = l(m_i | z_t, x_t) + l_{t-1,i} - l_0$$

Since we have chosen a prior occupancy probability of 0.5, our prior
log odds are zero:

$$l_0 = \log \frac{0.5}{1-0.5} = 0$$

This means that every time we observe a cell as occupied, we add
approximately 0.847 to its log odds, and every time we observe a cell
as free, we subtract approximately 0.847 from its log odds.

If a cell is not observed, our inverse sensor model returns the prior
log odds, which cancel out:

$$l_{t,i} = l_0 + l_{t-1,i} - l_0 = l_{t-1,i}$$

This is a useful property of our algorithm since it means that we only
need to update the cells that our sensors actually observe rather than
iterate through the entire map.

Another practical consideration is that as we accumulate observations,
our occupancy probabilities can approach 0 or 1 to such an extent that
it would take a large number of contradictory observations to change them.

To avoid this, we can clamp our log odds between a minimum and maximum
value:

$$l_{t,i} = \max(l_{min}, \min(l_{max}, l_{t,i}))$$

This limits how confident we can become about the occupancy of a cell
and allows our map to more readily adapt to changes in the environment.

Importantly, the occupancy mapping algorithm itself is independent of
the type of sensor we are using. As long as we can define an inverse
sensor model that estimates the occupancy probability of a cell given
an observation and a pose, we can use the same recursive algorithm to
construct our map.


# Note Graph Basd SLAM is pretty cool https://www.youtube.com/watch?v=saVZtgPyyJQ



