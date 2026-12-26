package com.mirro.eval;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.io.IOException;
import java.io.InputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Tests the four evaluation endpoints. A small fake sync server (built into the JDK) stands in for the
 * real one, so we can check exactly what the API sends to it and that roles are enforced BEFORE it is called.
 */
@SpringBootTest(properties = "mirro.eval.enabled=true")
@AutoConfigureMockMvc
@ActiveProfiles("test")
class EvalEndpointsTest {

    static final String SECRET = "test-internal-secret-123456";

    record Seen(String method, String path, String secret, String body) {
    }

    static final List<Seen> seen = new CopyOnWriteArrayList<>();
    static final HttpServer fakeSync = startFakeSync();

    static HttpServer startFakeSync() {
        try {
            HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
            server.createContext("/", exchange -> {
                String body = read(exchange.getRequestBody());
                seen.add(new Seen(exchange.getRequestMethod(), exchange.getRequestURI().getPath(),
                        exchange.getRequestHeaders().getFirst("x-internal-secret"), body));
                int status = 200;
                String answer;
                String method = exchange.getRequestMethod();
                if (body.contains("\"bad\"")) {
                    status = 400;
                    answer = "{\"error\":\"type must be one of sticky, rect\"}";
                } else if (method.equals("GET")) {
                    answer = "{\"objects\":[{\"id\":\"o1\",\"type\":\"sticky\",\"x\":1,\"y\":2,\"w\":3,\"h\":4,\"text\":\"hi\"}]}";
                } else if (method.equals("POST")) {
                    status = 201; // the real sync server answers 201; the API must still answer 200
                    answer = "{\"id\":\"new-1\"}";
                } else {
                    answer = "{\"id\":\"o1\",\"x\":99}";
                }
                byte[] bytes = answer.getBytes(StandardCharsets.UTF_8);
                exchange.getResponseHeaders().add("Content-Type", "application/json");
                exchange.sendResponseHeaders(status, bytes.length);
                exchange.getResponseBody().write(bytes);
                exchange.close();
            });
            server.start();
            return server;
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    static String read(InputStream in) throws IOException {
        return new String(in.readAllBytes(), StandardCharsets.UTF_8);
    }

    @DynamicPropertySource
    static void properties(DynamicPropertyRegistry registry) {
        registry.add("mirro.sync.internal-url", () -> "http://127.0.0.1:" + fakeSync.getAddress().getPort());
        registry.add("mirro.sync.internal-secret", () -> SECRET);
    }

    @AfterAll
    static void stop() {
        fakeSync.stop(0);
    }

    @Autowired
    MockMvc mvc;

    @Autowired
    ObjectMapper json;

    private JsonNode newSession() throws Exception {
        String text = mvc.perform(post("/api/eval/session")).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return json.readTree(text);
    }

    private MockHttpServletRequestBuilder withToken(MockHttpServletRequestBuilder request, String token) {
        return token == null ? request : request.header("Authorization", "Bearer " + token);
    }

    private MvcResult send(MockHttpServletRequestBuilder request, String token, String body, int expected) throws Exception {
        MockHttpServletRequestBuilder builder = withToken(request, token);
        if (body != null) {
            builder.contentType(MediaType.APPLICATION_JSON).content(body);
        }
        return mvc.perform(builder).andExpect(status().is(expected)).andReturn();
    }

    @Test
    void sessionReturnsTheDocumentedShapeAndWorkingTokens() throws Exception {
        JsonNode s = newSession();
        List<String> keys = new java.util.ArrayList<>();
        s.fieldNames().forEachRemaining(keys::add);
        assertEquals(List.of("board_id", "owner_token", "editor_token", "commenter_token", "viewer_token"), keys);
        String board = s.get("board_id").asText();
        String[][] expected = {{"owner_token", "OWNER"}, {"editor_token", "EDITOR"},
                {"commenter_token", "COMMENTER"}, {"viewer_token", "VIEWER"}};
        for (String[] pair : expected) {
            String body = send(get("/api/boards/" + board), s.get(pair[0]).asText(), null, 200)
                    .getResponse().getContentAsString();
            assertEquals(pair[1], json.readTree(body).get("role").asText(), pair[0]);
        }
    }

    @Test
    void everyRoleCanReadObjectsAndTheSecretIsSentToTheSyncServer() throws Exception {
        JsonNode s = newSession();
        String board = s.get("board_id").asText();
        seen.clear();
        for (String token : List.of("owner_token", "editor_token", "commenter_token", "viewer_token")) {
            String body = send(get("/api/boards/" + board + "/objects"), s.get(token).asText(), null, 200)
                    .getResponse().getContentAsString();
            JsonNode objects = json.readTree(body).get("objects");
            assertEquals("hi", objects.get(0).get("text").asText());
        }
        assertEquals(4, seen.size());
        Seen first = seen.get(0);
        assertEquals("GET", first.method());
        assertEquals("/internal/boards/" + board + "/objects", first.path());
        assertEquals(SECRET, first.secret());
    }

    @Test
    void onlyEditorsAndOwnersCanCreateAndPatch() throws Exception {
        JsonNode s = newSession();
        String board = s.get("board_id").asText();
        String create = "{\"type\":\"sticky\",\"x\":10,\"y\":20,\"w\":160,\"h\":160,\"text\":\"hello\"}";

        seen.clear();
        // weak roles are refused and the sync server is never called
        send(post("/api/boards/" + board + "/objects"), s.get("viewer_token").asText(), create, 403);
        send(post("/api/boards/" + board + "/objects"), s.get("commenter_token").asText(), create, 403);
        send(patch("/api/boards/" + board + "/objects/o1"), s.get("viewer_token").asText(), "{\"x\":1}", 403);
        send(patch("/api/boards/" + board + "/objects/o1"), s.get("commenter_token").asText(), "{\"x\":1}", 403);
        assertEquals(0, seen.size(), "the sync server must not be reached for forbidden calls");

        for (String token : List.of("editor_token", "owner_token")) {
            String answer = send(post("/api/boards/" + board + "/objects"), s.get(token).asText(), create, 200)
                    .getResponse().getContentAsString();
            assertEquals("new-1", json.readTree(answer).get("id").asText());
        }
        Seen last = seen.get(seen.size() - 1);
        assertEquals("POST", last.method());
        assertTrue(last.body().contains("\"text\":\"hello\""), "the body is passed on unchanged");

        String patched = send(patch("/api/boards/" + board + "/objects/o1"), s.get("editor_token").asText(), "{\"x\":99}", 200)
                .getResponse().getContentAsString();
        assertEquals(99, json.readTree(patched).get("x").asInt());
        assertEquals("PATCH", seen.get(seen.size() - 1).method());
        assertEquals("/internal/boards/" + board + "/objects/o1", seen.get(seen.size() - 1).path());
    }

    @Test
    void noTokenIs401AndAnotherBoardsUserIs404() throws Exception {
        JsonNode a = newSession();
        JsonNode b = newSession();
        String boardA = a.get("board_id").asText();
        send(get("/api/boards/" + boardA + "/objects"), null, null, 401);
        send(post("/api/boards/" + boardA + "/objects"), null, "{\"type\":\"sticky\"}", 401);
        // the owner of a different board cannot see this board at all
        send(get("/api/boards/" + boardA + "/objects"), b.get("owner_token").asText(), null, 404);
        send(post("/api/boards/" + boardA + "/objects"), b.get("owner_token").asText(), "{\"type\":\"sticky\"}", 404);
    }

    @Test
    void validationErrorsFromTheSyncServerReachTheCaller() throws Exception {
        JsonNode s = newSession();
        String board = s.get("board_id").asText();
        String answer = send(post("/api/boards/" + board + "/objects"), s.get("editor_token").asText(),
                "{\"type\":\"bad\"}", 400).getResponse().getContentAsString();
        assertTrue(answer.contains("type must be one of"));
    }

    @Test
    void oddObjectIdsAreRejectedBeforeTheyReachTheSyncServer() throws Exception {
        JsonNode s = newSession();
        String board = s.get("board_id").asText();
        seen.clear();
        send(patch("/api/boards/" + board + "/objects/a..b%20c"), s.get("editor_token").asText(), "{\"x\":1}", 400);
        assertEquals(0, seen.size());
    }

    @Test
    void everySessionGetsItsOwnBoard() throws Exception {
        assertTrue(!newSession().get("board_id").asText().equals(newSession().get("board_id").asText()));
    }
}
