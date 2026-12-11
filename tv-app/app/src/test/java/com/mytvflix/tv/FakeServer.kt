package com.mytvflix.tv

import mockwebserver3.Dispatcher
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import mockwebserver3.RecordedRequest
import okio.Buffer

/** Serves prepared JSON answers by path (and query), so requests may come in any order. */
class FakeServerRoutes : Dispatcher() {
    private val routes = mutableMapOf<String, MockResponse>()

    /** [pathAndQuery] such as "/v1/movies?offset=0&limit=50", or a path alone to match any query. */
    fun json(pathAndQuery: String, body: String, code: Int = 200) {
        routes[pathAndQuery] = MockResponse.Builder()
            .code(code)
            .addHeader("Content-Type", "application/json; charset=utf-8")
            .body(body.trimIndent())
            .build()
    }

    /**
     * Answers [path] only when the request has exactly these query parameters, in any order
     * (values compared decoded, so "Sci-Fi & Fantasy" matches however it is encoded).
     */
    fun json(path: String, query: Map<String, String>, body: String) {
        val response = MockResponse.Builder()
            .code(200)
            .addHeader("Content-Type", "application/json; charset=utf-8")
            .body(body.trimIndent())
            .build()
        byQuery.add(Triple(path, query, response))
    }

    private val byQuery = mutableListOf<Triple<String, Map<String, String>, MockResponse>>()

    fun status(pathAndQuery: String, code: Int) {
        routes[pathAndQuery] = MockResponse.Builder().code(code).build()
    }

    fun bytes(path: String, body: ByteArray, headers: Map<String, String> = emptyMap(), code: Int = 200) {
        val builder = MockResponse.Builder()
            .code(code)
            .body(Buffer().write(body))
        headers.forEach { (name, value) -> builder.addHeader(name, value) }
        routes[path] = builder.build()
    }

    override fun dispatch(request: RecordedRequest): MockResponse {
        val url = request.url
        val withQuery = url.encodedPath + (url.encodedQuery?.let { "?$it" } ?: "")
        val params = url.queryParameterNames.associateWith { url.queryParameter(it).orEmpty() }
        val queried = byQuery.lastOrNull { (path, query, _) -> path == url.encodedPath && query == params }?.third
        return routes[withQuery] ?: queried ?: routes[url.encodedPath] ?: MockResponse.Builder().code(404).build()
    }
}

fun MockWebServer.routes(): FakeServerRoutes = FakeServerRoutes().also { dispatcher = it }
