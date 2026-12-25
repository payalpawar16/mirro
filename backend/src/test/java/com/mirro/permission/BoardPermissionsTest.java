package com.mirro.permission;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Tests the four roles through the real HTTP endpoints. Each test builds its own users and board,
 * so tests never depend on each other.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class BoardPermissionsTest {

    @Autowired
    MockMvc mvc;

    @Autowired
    ObjectMapper json;

    record TestUser(String email, String token) {
    }

    /** One owner, one board, and one user for each of the other roles. */
    record Fixture(TestUser owner, TestUser editor, TestUser commenter, TestUser viewer,
                   TestUser stranger, String workspaceId, String boardId) {
    }

    // ---------- helpers ----------

    private JsonNode call(HttpMethod method, String url, TestUser user, Object body, int expectedStatus)
            throws Exception {
        MockHttpServletRequestBuilder req = request(method, url);
        if (user != null) {
            req.header("Authorization", "Bearer " + user.token());
        }
        if (body != null) {
            req.contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body));
        }
        String response = mvc.perform(req).andExpect(status().is(expectedStatus))
                .andReturn().getResponse().getContentAsString();
        return response.isBlank() ? json.nullNode() : json.readTree(response);
    }

    private TestUser newUser(String label) throws Exception {
        String email = label + "-" + UUID.randomUUID() + "@example.com";
        JsonNode result = call(HttpMethod.POST, "/api/auth/register", null,
                Map.of("email", email, "password", "password123", "displayName", label), 201);
        return new TestUser(email, result.get("token").asText());
    }

    private Fixture setup() throws Exception {
        TestUser owner = newUser("owner");
        TestUser editor = newUser("editor");
        TestUser commenter = newUser("commenter");
        TestUser viewer = newUser("viewer");
        TestUser stranger = newUser("stranger");

        String workspaceId = call(HttpMethod.POST, "/api/workspaces", owner,
                Map.of("name", "Team"), 201).get("id").asText();
        String boardId = call(HttpMethod.POST, "/api/workspaces/" + workspaceId + "/boards", owner,
                Map.of("title", "Sprint retro"), 201).get("id").asText();

        String membersUrl = "/api/boards/" + boardId + "/members";
        call(HttpMethod.PUT, membersUrl, owner, Map.of("email", editor.email(), "role", "EDITOR"), 200);
        call(HttpMethod.PUT, membersUrl, owner, Map.of("email", commenter.email(), "role", "COMMENTER"), 200);
        call(HttpMethod.PUT, membersUrl, owner, Map.of("email", viewer.email(), "role", "VIEWER"), 200);
        return new Fixture(owner, editor, commenter, viewer, stranger, workspaceId, boardId);
    }

    // ---------- tests ----------

    @Test
    void creatorBecomesOwnerAndSeesTheBoardInTheirList() throws Exception {
        TestUser owner = newUser("owner");
        String workspaceId = call(HttpMethod.POST, "/api/workspaces", owner,
                Map.of("name", "Mine"), 201).get("id").asText();
        JsonNode board = call(HttpMethod.POST, "/api/workspaces/" + workspaceId + "/boards", owner,
                Map.of("title", "First"), 201);
        assertEquals("OWNER", board.get("role").asText());

        JsonNode list = call(HttpMethod.GET, "/api/boards", owner, null, 200);
        assertEquals(1, list.size());
        assertEquals("First", list.get(0).get("title").asText());
    }

    @Test
    void anonymousIs401AndStrangerIs404() throws Exception {
        Fixture f = setup();
        call(HttpMethod.GET, "/api/boards/" + f.boardId(), null, null, 401);
        call(HttpMethod.GET, "/api/boards/" + f.boardId(), f.stranger(), null, 404);
    }

    @Test
    void everyRoleSeesTheBoardWithItsOwnRole() throws Exception {
        Fixture f = setup();
        String url = "/api/boards/" + f.boardId();
        assertEquals("OWNER", call(HttpMethod.GET, url, f.owner(), null, 200).get("role").asText());
        assertEquals("EDITOR", call(HttpMethod.GET, url, f.editor(), null, 200).get("role").asText());
        assertEquals("COMMENTER", call(HttpMethod.GET, url, f.commenter(), null, 200).get("role").asText());
        assertEquals("VIEWER", call(HttpMethod.GET, url, f.viewer(), null, 200).get("role").asText());
    }

    @Test
    void onlyTheOwnerCanManageMembers() throws Exception {
        Fixture f = setup();
        String url = "/api/boards/" + f.boardId() + "/members";
        Map<String, String> body = Map.of("email", f.stranger().email(), "role", "VIEWER");
        call(HttpMethod.PUT, url, f.editor(), body, 403);
        call(HttpMethod.PUT, url, f.commenter(), body, 403);
        call(HttpMethod.PUT, url, f.viewer(), body, 403);
        call(HttpMethod.GET, url, f.editor(), null, 403);
        call(HttpMethod.PUT, url, f.owner(), body, 200);
        call(HttpMethod.GET, "/api/boards/" + f.boardId(), f.stranger(), null, 200);
    }

    @Test
    void onlyTheOwnerCanRenameOrDelete() throws Exception {
        Fixture f = setup();
        String url = "/api/boards/" + f.boardId();
        call(HttpMethod.PATCH, url, f.editor(), Map.of("title", "Hacked"), 403);
        call(HttpMethod.DELETE, url, f.viewer(), null, 403);

        JsonNode renamed = call(HttpMethod.PATCH, url, f.owner(), Map.of("title", "Renamed"), 200);
        assertEquals("Renamed", renamed.get("title").asText());

        call(HttpMethod.DELETE, url, f.owner(), null, 204);
        call(HttpMethod.GET, url, f.owner(), null, 404);
    }

    @Test
    void theLastOwnerCannotBeDemotedOrRemoved() throws Exception {
        Fixture f = setup();
        String url = "/api/boards/" + f.boardId() + "/members";
        call(HttpMethod.PUT, url, f.owner(), Map.of("email", f.owner().email(), "role", "EDITOR"), 409);

        JsonNode members = call(HttpMethod.GET, url, f.owner(), null, 200);
        String ownerId = null;
        for (JsonNode m : members) {
            if (m.get("email").asText().equals(f.owner().email())) {
                ownerId = m.get("userId").asText();
            }
        }
        call(HttpMethod.DELETE, url + "/" + ownerId, f.owner(), null, 409);
    }

    @Test
    void workspaceViewerCannotCreateBoards() throws Exception {
        Fixture f = setup();
        call(HttpMethod.POST, "/api/workspaces/" + f.workspaceId() + "/members", f.owner(),
                Map.of("email", f.viewer().email(), "role", "VIEWER"), 200);
        call(HttpMethod.POST, "/api/workspaces/" + f.workspaceId() + "/boards", f.viewer(),
                Map.of("title", "Nope"), 403);
        call(HttpMethod.POST, "/api/workspaces/" + f.workspaceId() + "/boards", f.stranger(),
                Map.of("title", "Nope"), 404);
    }

    @Test
    void shareLinkGivesTheLinkRoleAndNothingMore() throws Exception {
        Fixture f = setup();
        JsonNode link = call(HttpMethod.POST, "/api/boards/" + f.boardId() + "/share-links", f.owner(),
                Map.of("role", "VIEWER"), 201);
        String token = link.get("token").asText();

        JsonNode joined = call(HttpMethod.POST, "/api/share-links/" + token + "/join", f.stranger(), null, 200);
        assertEquals("VIEWER", joined.get("role").asText());
        call(HttpMethod.GET, "/api/boards/" + f.boardId(), f.stranger(), null, 200);
        // a viewer cannot create links or rename
        call(HttpMethod.POST, "/api/boards/" + f.boardId() + "/share-links", f.stranger(),
                Map.of("role", "EDITOR"), 403);
        call(HttpMethod.PATCH, "/api/boards/" + f.boardId(), f.stranger(), Map.of("title", "x"), 403);
    }

    @Test
    void shareLinkCanNeverGrantOwner() throws Exception {
        Fixture f = setup();
        call(HttpMethod.POST, "/api/boards/" + f.boardId() + "/share-links", f.owner(),
                Map.of("role", "OWNER"), 400);
    }

    @Test
    void revokedAndUnknownLinksAreRejected() throws Exception {
        Fixture f = setup();
        String url = "/api/boards/" + f.boardId() + "/share-links";
        String token = call(HttpMethod.POST, url, f.owner(), Map.of("role", "EDITOR"), 201)
                .get("token").asText();
        call(HttpMethod.DELETE, url + "/" + token, f.owner(), null, 204);
        call(HttpMethod.POST, "/api/share-links/" + token + "/join", f.stranger(), null, 404);
        call(HttpMethod.POST, "/api/share-links/not-a-real-token/join", f.stranger(), null, 404);
    }

    @Test
    void openingALinkNeverLowersExistingAccess() throws Exception {
        Fixture f = setup();
        String token = call(HttpMethod.POST, "/api/boards/" + f.boardId() + "/share-links", f.owner(),
                Map.of("role", "VIEWER"), 201).get("token").asText();
        JsonNode result = call(HttpMethod.POST, "/api/share-links/" + token + "/join", f.editor(), null, 200);
        assertEquals("EDITOR", result.get("role").asText());
    }

    @Test
    void unknownRoleTextIsRejected() throws Exception {
        Fixture f = setup();
        call(HttpMethod.PUT, "/api/boards/" + f.boardId() + "/members", f.owner(),
                Map.of("email", f.stranger().email(), "role", "SUPERUSER"), 400);
    }
}
