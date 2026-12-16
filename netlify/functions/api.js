// Netlify Function: Main API Handler
// Routes API calls to appropriate handlers

exports.handler = async (event) => {
  const path = event.path;

  // Parse the API path
  const pathMatch = path.match(/^\/\.netlify\/functions\/api(\/.*)$/);
  if (!pathMatch) {
    return {
      statusCode: 404,
      body: JSON.stringify({ error: 'API endpoint not found' })
    };
  }

  const apiPath = pathMatch[1];

  try {
    // Overview endpoint
    if (apiPath === '/overview' && event.httpMethod === 'GET') {
      return {
        statusCode: 200,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          apiVersion: '1.0.0',
          status: 'ready',
          repos: [],
          projects: [],
          settings: {
            allowEdits: false,
            theme: 'auto'
          }
        })
      };
    }

    // Settings endpoint
    if (apiPath === '/settings' && event.httpMethod === 'GET') {
      return {
        statusCode: 200,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          theme: 'auto',
          allowEdits: false,
          repos: [],
          instructions: {}
        })
      };
    }

    // Repos endpoint
    if (apiPath === '/repos' && event.httpMethod === 'GET') {
      return {
        statusCode: 200,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          repos: []
        })
      };
    }

    // Default: endpoint not found
    return {
      statusCode: 404,
      body: JSON.stringify({ error: `Endpoint ${apiPath} not found` })
    };
  } catch (error) {
    console.error('API Error:', error);
    return {
      statusCode: 500,
      body: JSON.stringify({ error: error.message })
    };
  }
};
