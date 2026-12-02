# SLAM 



# Occupancy Grid

A grid of 2D values each with a probability of that cell being occupied or not. 

Assumptions:
- place is occupied or free
- grid cells are independent of each other
- the world is static

3D voxel grid is also possible using voxels.

Note we can use features aka landmarks to localize in a space or we can use these type of volumetric maps such as an occupancy grid to do the same. The pro is that there is no choice of landmarks to decide in the volumetric case and the volumetric approach also gives us free space not just our position relative to some landmarks. 


Problem: Compute a map of the environment $m^*$ that we are most likely to observe given that we know our position $x$ and pose $z$ over time:
$$m^* =argmax_mP(m | x_1,z_1 ... x_t, z_t)$$

Note: this formulation has a simplifying assumption that we exactly know our position in the world, whereas in real life we might only know our sensor data $z$ and the commands we have sent to the robot $u$.

A map is a set of features, often points, gathered from sensor data such as images or distance measurements. The more feature observations we have the more certain we may be in our localization and map. 


