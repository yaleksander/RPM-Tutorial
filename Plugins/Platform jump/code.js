const pluginName = "Platform jump";

const raycaster = new THREE.Raycaster();
const up = new THREE.Vector3(0, 1, 0);
const down = new THREE.Vector3(0, -1, 0);
const timeout = 10;

var jumpPlugin_gravity = 0.005;

function getPortionMeshes(result, portion, ignoreMountains = false, ignoreAllButFloors = false)
{
	if (!!portion)
	{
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
		if (!!portion.staticFloorsMesh)
			result.push(portion.staticFloorsMesh);
		if (!!portion.staticAutotilesList)
			for (const list of portion.staticAutotilesList)
				if (!!list)
					for (const autotile of list)
						result.push(autotile.mesh);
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

function getMeshLowestVertices(mesh, reverse = false)
{
	const positionAttribute = mesh.geometry.getAttribute("position");
	const vertex = new THREE.Vector3();
	const mp = Scene.Map.current.mapProperties;
	vertex.fromBufferAttribute(positionAttribute, 0);
	vertex.set(vertex.x % mp.length, vertex.y, vertex.z % mp.width);
	mesh.localToWorld(vertex);
	var limit = vertex.y;
	for (var j = 1; j < positionAttribute.count; j++)
	{
		vertex.fromBufferAttribute(positionAttribute, j);
		mesh.localToWorld(vertex);
		if ((!reverse && vertex.y < limit) || (reverse && vertex.y > limit))
			limit = vertex.y;
	}
	const arr = [];
	for (var j = 0; j < positionAttribute.count; j++)
	{
		vertex.fromBufferAttribute(positionAttribute, j);
		mesh.localToWorld(vertex);
		if (vertex.y == limit)
			arr.push(vertex.set(vertex.x % mp.length, vertex.y, vertex.z % mp.width).clone());
	}
	return arr;
}

function getFutureYPos(obj, vy)
{
	const px = 1.0 / Data.Systems.SQUARE_SIZE;
	const len = Math.abs(vy) + px;
	const fpos = obj.position.clone().setY(obj.position.y + vy);
	if (vy < 0)
	{
		const collision = raycastFloors(obj.position.clone().setY(obj.position.y + px), down, len, false, !obj.meshBoundingBox);
		if (collision !==  null)
			return collision;
	}
	for (var i = 0; i < obj.meshBoundingBox?.length; i++)
	{
		obj.updateBBPosition(obj.position);
		const bbVertices = getMeshLowestVertices(obj.meshBoundingBox[i], vy > 0);
		for (const vertex of bbVertices)
		{
			vertex.setY(vertex.y + px);
			const collision = raycastFloors(vertex, vy < 0 ? down : up, len, true);
			if (collision !== null)
				return collision - (vy < 0 ? 0 : (bbVertices[0].y - obj.position.y));
		}
		obj.updateBBPosition(fpos);
		for (const [, objects] of Scene.Map.current.objectsSpatialHash)
			for (const object of objects)
				if (object != obj)
					for (const mesh of object.meshBoundingBox)
						if (Manager.Collisions.obbVSobb(obj.meshBoundingBox[i].geometry, mesh.geometry))
							return (vy <= 0) ? getMeshLowestVertices(mesh, true)[0].y : (obj.position.y - bbVertices[0].y + getMeshLowestVertices(mesh)[0].y);
	}
	return obj.position.y + vy;
}

function moveVertical(obj, vy)
{
	if (obj.jumpPlugin_fixedVelocityEnabled && !obj.jumpPlugin_jumpFlag)
		vy = obj.jumpPlugin_fixedVelocity;
	if (obj.jumpPlugin_overrideJump)
	{
		vy = obj.jumpPlugin_overrideJump;
		obj.jumpPlugin_overrideJump = 0;
	}
	if (vy <= 0)
	{
		obj.jumpPlugin_jumpFlag = false;
		obj.jumpPlugin_fallFlag = true;
	}
	const prevY = obj.position.y;
	const g = obj.jumpPlugin_selfGravityEnabled ? obj.jumpPlugin_selfGravity : jumpPlugin_gravity;
	obj.position.setY(getFutureYPos(obj, vy));
	obj.updateBBPosition(obj.position);
	if (obj.position.y != prevY)
		setTimeout(moveVertical, timeout, obj, vy - g, vy);
	else if ((g < 0) ? (vy < 0) : (vy > 0))
		setTimeout(moveVertical, timeout, obj, -g, 0);
	else
	{
		obj.jumpPlugin_fallFlag = false;
		console.log("landed");
	}
}

function isAirborne(obj)
{
	return obj.jumpPlugin_fallFlag || obj.jumpPlugin_jumpFlag;// || getFuturePosition(obj, -1) != obj.position.y;
}

Manager.Plugins.registerCommand(pluginName, "Jump", (id, peak) =>
{
	Core.MapObject.search(id, (result) =>
	{
		const gravity = result.object.jumpPlugin_selfGravityEnabled ? result.object.jumpPlugin_selfGravity : jumpPlugin_gravity;
		if (!isAirborne(result.object))
		{
			result.object.jumpPlugin_jumpFlag = true;
			result.object.jumpPlugin_fallFlag = false;
			// consider v² = v0² + 2aΔs. we want to find v0. a = -gravity, Δs = peak, v = 0. then: v0 = √(2 * peak * gravity)
			setTimeout(moveVertical, 1, result.object, Math.sqrt(2 * peak * gravity));
		}
		else
			result.object.jumpPlugin_overrideJump = Math.sqrt(2 * peak * gravity);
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

Manager.Plugins.registerCommand(pluginName, "Enable air movement", (id, enable) =>
{
	Core.MapObject.search(id, (result) =>
	{
		result.object.ignoreFloor = enable;
	}, Core.ReactionInterpreter.currentObject);
});

Manager.Plugins.registerCommand(pluginName, "Set fixed velocity", (id, enable, value) =>
{
	Core.MapObject.search(id, (result) =>
	{
		result.object.jumpPlugin_fixedVelocity = value;
		result.object.jumpPlugin_fixedVelocityEnabled = enable;
	}, Core.ReactionInterpreter.currentObject);	
});

Manager.Plugins.registerCommand(pluginName, "Set gravity", (value) =>
{
	jumpPlugin_gravity = value / 1000;
});

Manager.Plugins.registerCommand(pluginName, "Set individual gravity", (id, enable, value) =>
{
	Core.MapObject.search(id, (result) =>
	{
		result.object.jumpPlugin_selfGravity = value / 1000;
		result.object.jumpPlugin_selfGravityEnabled = enable;
	}, Core.ReactionInterpreter.currentObject);	
});
