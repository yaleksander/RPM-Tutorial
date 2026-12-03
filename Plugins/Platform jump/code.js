const pluginName = "Platform jump";

const gravity = Manager.Plugins.getParameter(pluginName, "Gravity") / 1000;
const raycaster = new THREE.Raycaster();
const up = new THREE.Vector3(0, 1, 0);
const down = new THREE.Vector3(0, -1, 0);
const timeout = 10;

function getPortionMeshes(result, portion, ignoreMountains = false, ignoreAllButFloors = false)
{
	if (!!portion)
	{
		if (!!portion.staticFloorsMesh)
			result.push(portion.staticFloorsMesh);
		if (!ignoreAllButFloors && !!portion.staticSpritesMesh)
			result.push(portion.staticSpritesMesh);
		if (!ignoreAllButFloors && !!portion.faceSpritesMesh)
			result.push(portion.faceSpritesMesh);
		if (!ignoreAllButFloors && !!portion.staticWallsList)
			for (const wall of portion.staticWallsList)
				result.push(wall);
		if (!ignoreAllButFloors && !!portion.staticObjects3DList)
			for (const wall of portion.staticObjects3DList)
				result.push(wall);
		if (!ignoreMountains && !!portion.staticMountainsList)
			for (const [, mountain] of portion.staticMountainsList)
				result.push(mountain.mesh);
	}
}

function raycastFloors(position, direction, length, ignoreMountains = false, ignoreAllButFloors = false)
{
	const previousPortion = Scene.Map.current.getMapPortionByPosition(Core.Position.createFromVector3(position));
	const futurePortion = Scene.Map.current.getMapPortionByPosition(Core.Position.createFromVector3(position.clone().add(direction)));
	const arr = [];
	getPortionMeshes(arr, previousPortion, ignoreMountains, ignoreAllButFloors);
	getPortionMeshes(arr, futurePortion, ignoreMountains, ignoreAllButFloors);
	if (arr.length == 0)
		return null;
	raycaster.set(position, direction);
	raycaster.far = length;
	const intersect = raycaster.intersectObjects(arr);
	if (intersect.length > 0)
		return intersect[0].point.y;
	return null;
}

function getFutureYPos(obj, vy)
{
	const vertex = new THREE.Vector3();
	const px = 1.0 / Data.Systems.SQUARE_SIZE;
	const len = Math.abs(vy) + px;
	const mp = Scene.Map.current.mapProperties;
	var collision = raycastFloors(obj.position, down, len, false, !obj.meshBoundingBox);
	if (vy < 0 && collision !==  null)
		return collision;
	for (var i = 0; i < obj.meshBoundingBox?.length; i++)
	{
		const positionAttribute = obj.meshBoundingBox[i].geometry.getAttribute("position");
		vertex.fromBufferAttribute(positionAttribute, 0);
		vertex.set(vertex.x % mp.length, vertex.y, vertex.z % mp.width);
		obj.meshBoundingBox[i].localToWorld(vertex);
		var limit = vertex.y;
		for (var j = 1; j < positionAttribute.count; j++)
		{
			vertex.fromBufferAttribute(positionAttribute, j);
			vertex.set(vertex.x % mp.length, vertex.y, vertex.z % mp.width);
			obj.meshBoundingBox[i].localToWorld(vertex);
			if ((vy < 0 && vertex.y < limit) || (vy > 0 && vertex.y > limit))
				limit = vertex.y;
		}
		for (var j = 0; j < positionAttribute.count; j++)
		{
			vertex.fromBufferAttribute(positionAttribute, j);
			obj.meshBoundingBox[i].localToWorld(vertex);
			if (vertex.y == limit)
			{
				vertex.set(vertex.x % mp.length, vertex.y + px, vertex.z % mp.width);
				collision = raycastFloors(vertex, vy < 0 ? down : up, len, true);
				if (collision !== null)
					return collision - (vy < 0 ? 0 : (limit - obj.position.y));
			}
		}
	}
	return obj.position.y + vy;
}

function adjustMapLoop(pos, fpos, axis, limit, mapLoopEnabled)
{
	if ((!mapLoopEnabled) && (pos[axis] < 0 || pos[axis] >= limit))
		return true;
	if (fpos[axis] < 0)
	{
		fpos[axis] += limit;
		pos[axis] += limit;
	}
	else if (fpos[axis] >= limit)
	{
		fpos[axis] -= limit;
		pos[axis] -= limit;
	}
	return false;
}

function moveHorizontal(obj, v0, time)
{
	obj.updateTerrain();
	const fpos = obj.position.clone().add(v0);
	const orig = obj.position.clone();
	const m = Scene.Map.current;
	const mp = m.mapProperties;

	const blockX = adjustMapLoop(obj.position, fpos, 'x', mp.length, m.mapLoopPlugin_loopX);
	const blockZ = adjustMapLoop(obj.position, fpos, 'z', mp.width, m.mapLoopPlugin_loopZ);

	obj.position = getFuturePosition(obj, orig, fpos);
	if (!blockX && !blockZ && Core.Game.current.playTime.time < time)
		setTimeout(moveHorizontal, timeout, obj, v0, time);
	obj.updateBBPosition(obj.position);
}

function moveVertical(obj, vy)
{
	if (obj.jumpPlugin_fixedVelocityEnabled && !obj.jumpPlugin_jumpFlag)
		vy = obj.jumpPlugin_fixedVelocity;
	if (vy <= 0)
	{
		obj.jumpPlugin_jumpFlag = false;
		obj.jumpPlugin_fallFlag = true;
	}
	const prevY = obj.position.y;
	obj.position.setY(getFutureYPos(obj, vy));
	obj.updateBBPosition(obj.position);
	if (obj.position.y != prevY)
		setTimeout(moveVertical, timeout, obj, vy - gravity, vy);
	else if (vy > 0)
		setTimeout(moveVertical, timeout, obj, -gravity, 0);
	else
		obj.jumpPlugin_fallFlag = false;
}

function isAirborne(obj)
{
	return obj.jumpPlugin_fallFlag || obj.jumpPlugin_jumpFlag || !!getFuturePosition(obj, down, obj.position.clone().add(down))[0];
}

Manager.Plugins.registerCommand(pluginName, "Jump", (id, peak) =>
{
	Core.MapObject.search(id, (result) =>
	{
		result.object.jumpPlugin_jumpFlag = true;
		result.object.jumpPlugin_fallFlag = false;
		// consider v² = v0² + 2aΔs. we want to find v0. a = -gravity, Δs = peak, v = 0. then: v0 = √(2 * peak * gravity)
		setTimeout(moveVertical, 1, result.object, Math.sqrt(2 * peak * gravity));
	}, Core.ReactionInterpreter.currentObject);
});

Manager.Plugins.registerCommand(pluginName, "Fall", (id) =>
{
	Core.MapObject.search(id, (result) =>
	{
		if (!isAirborne(result.object))
		{
			result.object.jumpPlugin_fallFlag = true;
			setTimeout(moveVertical, 1, result.object, -0.01);
		}
	}, Core.ReactionInterpreter.currentObject);
});

Manager.Plugins.registerCommand(pluginName, "Move", (id, x, z, spd, camera) =>
{
	Core.MapObject.search(id, (result) =>
	{
		const v = new THREE.Vector3(x, 0, z).normalize().applyAxisAngle(down, (camera ? Scene.Map.current.camera.horizontalAngle * Math.PI / 180 : -Math.PI / 2) + Math.PI / 2);
		v.multiplyScalar(spd * result.object.speed.getValue() * Core.MapObject.SPEED_NORMAL * Manager.Stack.averageElapsedTime);
		setTimeout(moveHorizontal, 1, result.object, new THREE.Vector3(v.x, 0, 0), 0);
		setTimeout(moveHorizontal, 1, result.object, new THREE.Vector3(0, 0, v.z), 0);
	}, Core.ReactionInterpreter.currentObject);
});
/*
Manager.Plugins.registerCommand(pluginName, "Check ground", (id, prop) =>
{
	Core.MapObject.search(id, (result) =>
	{
		Core.ReactionInterpreter.currentObject.properties[prop] = !isAirborne(result.object);
	}, Core.ReactionInterpreter.currentObject);
});
*/
Manager.Plugins.registerCommand(pluginName, "Set fixed velocity", (id, enable, value) =>
{
	Core.MapObject.search(id, (result) =>
	{
		result.object.jumpPlugin_fixedVelocity = value;
		result.object.jumpPlugin_fixedVelocityEnabled = enable;
	}, Core.ReactionInterpreter.currentObject);	
});
