const icons = {
    head: 'head', neck: 'neck', trapezius: 'shoulder', shoulder: 'shoulder',
    upper_arm: 'arm', elbow: 'elbow', forearm: 'arm', wrist: 'wrist', hand: 'hand',
    chest: 'torso', abdomen: 'torso', upper_back: 'back', lower_back: 'back',
    pelvis: 'hip', hip: 'hip', thigh: 'leg', knee: 'knee', calf: 'leg',
    ankle: 'foot', foot: 'foot',
};

function areaIcon(id) {
    const bodyPart = id.replace(/^[LR]_/, '');
    return '/assets/icons/' + (icons[bodyPart] || 'torso') + '.png';
}

module.exports = { areaIcon };
