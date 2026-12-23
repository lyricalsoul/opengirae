// keeps the id and the shapes as drawn, only shortens the numbers
export default {
	multipass: true,
	floatPrecision: 0,
	plugins: [{ name: 'preset-default', params: { overrides: { cleanupIds: false, collapseGroups: false, mergePaths: false, convertTransform: false } } }]
};
