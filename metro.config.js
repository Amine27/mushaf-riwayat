const { getDefaultConfig } = require('expo/metro-config')

const config = getDefaultConfig(__dirname)
// Reading packs (SQLite) and page files ship as assets.
config.resolver.assetExts.push('db', 'pages')

module.exports = config
