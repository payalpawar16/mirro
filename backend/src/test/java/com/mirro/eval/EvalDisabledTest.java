package com.mirro.eval;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import java.util.Map;
import java.util.UUID;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** With EVAL_ENABLED=false (the default) the four test hooks must not exist. */
@SpringBootTest(properties = "mirro.eval.enabled=false")
@AutoConfigureMockMvc
@ActiveProfiles("test")
class EvalDisabledTest {

    @Autowired
    MockMvc mvc;

    @Autowired
    ObjectMapper json;

    @Test
    void allFourEndpointsAnswer404WhenTheFlagIsOff() throws Exception {
        mvc.perform(post("/api/eval/session")).andExpect(status().isNotFound());

        // a normal, logged-in user
        String register = json.writeValueAsString(Map.of(
                "email", "plain-" + UUID.randomUUID() + "@test.dev", "password", "password123", "displayName", "Plain"));
        String response = mvc.perform(post("/api/auth/register").contentType(MediaType.APPLICATION_JSON).content(register))
                .andExpect(status().is2xxSuccessful()).andReturn().getResponse().getContentAsString();
        JsonNode node = json.readTree(response);
        String token = node.get("token").asText();
        String board = UUID.randomUUID().toString();

        mvc.perform(get("/api/boards/" + board + "/objects").header("Authorization", "Bearer " + token))
                .andExpect(status().isNotFound());
        mvc.perform(post("/api/boards/" + board + "/objects").header("Authorization", "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON).content("{\"type\":\"sticky\"}")).andExpect(status().isNotFound());
        mvc.perform(patch("/api/boards/" + board + "/objects/o1").header("Authorization", "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON).content("{\"x\":1}")).andExpect(status().isNotFound());
    }
}
