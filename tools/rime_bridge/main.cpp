#include <rime_api.h>

#include <algorithm>
#include <cstdlib>
#include <cstring>
#include <filesystem>
#include <iostream>
#include <sstream>
#include <stdexcept>
#include <string>
#include <vector>

namespace fs = std::filesystem;

namespace {

std::string env_or_empty(const char* name) {
  const char* value = std::getenv(name);
  return value ? std::string(value) : std::string();
}

std::string json_escape(const std::string& value) {
  std::ostringstream out;
  for (unsigned char ch : value) {
    switch (ch) {
      case '"':
        out << "\\\"";
        break;
      case '\\':
        out << "\\\\";
        break;
      case '\b':
        out << "\\b";
        break;
      case '\f':
        out << "\\f";
        break;
      case '\n':
        out << "\\n";
        break;
      case '\r':
        out << "\\r";
        break;
      case '\t':
        out << "\\t";
        break;
      default:
        if (ch < 0x20) {
          out << "\\u";
          constexpr char hex[] = "0123456789abcdef";
          out << "00" << hex[(ch >> 4) & 0xf] << hex[ch & 0xf];
        } else {
          out << static_cast<char>(ch);
        }
    }
  }
  return out.str();
}

void print_candidates(const std::vector<std::string>& candidates) {
  std::cout << "{\"candidates\":[";
  for (size_t i = 0; i < candidates.size(); ++i) {
    if (i) {
      std::cout << ",";
    }
    std::cout << "\"" << json_escape(candidates[i]) << "\"";
  }
  std::cout << "]}\n";
}

fs::path first_existing_dir(const std::vector<fs::path>& candidates) {
  for (const auto& candidate : candidates) {
    if (!candidate.empty() && fs::exists(candidate) && fs::is_directory(candidate)) {
      return candidate;
    }
  }
  return {};
}

fs::path default_user_dir() {
  std::string configured = env_or_empty("BEST_INPUT_METHOD_RIME_USER_DATA_DIR");
  if (!configured.empty()) {
    return configured;
  }
  configured = env_or_empty("RIME_USER_DATA_DIR");
  if (!configured.empty()) {
    return configured;
  }
  const std::string home = env_or_empty("HOME");
  if (!home.empty()) {
    return fs::path(home) / "Library" / "Application Support" / "best-input-method" / "rime";
  }
  throw std::runtime_error("Set HOME or BEST_INPUT_METHOD_RIME_USER_DATA_DIR.");
}

fs::path find_shared_data_dir(const char* argv0) {
  std::string configured = env_or_empty("BEST_INPUT_METHOD_RIME_SHARED_DATA_DIR");
  if (!configured.empty()) {
    return configured;
  }
  configured = env_or_empty("RIME_SHARED_DATA_DIR");
  if (!configured.empty()) {
    return configured;
  }

  fs::path exe_dir;
  try {
    exe_dir = fs::canonical(fs::path(argv0)).parent_path();
  } catch (...) {
    exe_dir = fs::current_path();
  }

  return first_existing_dir({
      fs::current_path() / "tools" / "rime_bridge" / "rime-data",
      exe_dir / "rime-data",
      exe_dir / ".." / "rime-data",
      exe_dir / ".." / ".." / "tools" / "rime_bridge" / "rime-data",
      "/Library/Input Methods/Squirrel.app/Contents/SharedSupport",
      "/opt/homebrew/share/rime-data",
      "/usr/local/share/rime-data",
  });
}

int max_candidates() {
  std::string configured = env_or_empty("BEST_INPUT_METHOD_RIME_MAX_CANDIDATES");
  if (configured.empty()) {
    return 9;
  }
  try {
    return std::clamp(std::stoi(configured), 1, 9);
  } catch (...) {
    return 9;
  }
}

void configure_traits(
    RimeTraits& traits,
    const std::string& shared_dir,
    const std::string& user_dir) {
  RIME_STRUCT_INIT(RimeTraits, traits);
  traits.shared_data_dir = shared_dir.c_str();
  traits.user_data_dir = user_dir.c_str();
  traits.distribution_name = "Best Input Method";
  traits.distribution_code_name = "best_input_method";
  traits.distribution_version = "0.1.1";
  traits.app_name = "rime.best_input_method";
  traits.min_log_level = 2;
  traits.log_dir = "";
}

void append_commit(RimeApi* api, RimeSessionId session, std::string& prefix) {
  RimeCommit commit{};
  RIME_STRUCT_INIT(RimeCommit, commit);
  if (api->get_commit(session, &commit)) {
    if (commit.text) {
      prefix.append(commit.text);
    }
    api->free_commit(&commit);
  }
}

std::string unconsumed(const RimeComposition& composition, const std::string& input) {
  // The selected preedit contains added syllable separators. Only the *tail*
  // length is a raw byte count, so never use sel_end as an input offset.
  if (composition.sel_end < 0 || composition.sel_end >= composition.length) {
    return {};
  }
  const auto length = static_cast<size_t>(composition.length - composition.sel_end);
  if (length <= input.size()) {
    return input.substr(input.size() - length);
  }
  return composition.preedit ? composition.preedit + composition.sel_end : "";
}

std::vector<std::string> collect_candidates(
    RimeApi* api, RimeSessionId session, int limit, std::string prefix) {
  // A punctuation key can commit the first clause before the next menu appears.
  append_commit(api, session, prefix);
  std::vector<std::string> candidates;
  const char* raw = RIME_API_AVAILABLE(api, get_input) ? api->get_input(session) : nullptr;
  const std::string input = raw ? raw : "";
  RimeContext context{};
  RIME_STRUCT_INIT(RimeContext, context);
  if (api->get_context(session, &context)) {
    for (int i = 0; i < context.menu.num_candidates && static_cast<int>(candidates.size()) < limit; ++i) {
      const char* text = context.menu.candidates[i].text;
      if (!text) {
        continue;
      }
      // Coverage varies even within one menu ("你好" vs "你hao"). Highlight
      // without selecting or committing, so this never trains the dictionary.
      if (i == context.menu.highlighted_candidate_index) {
        candidates.emplace_back(prefix + text + unconsumed(context.composition, input));
      } else if (RIME_API_AVAILABLE(api, highlight_candidate_on_current_page) &&
                 api->highlight_candidate_on_current_page(session, i)) {
        RimeContext alternate{};
        RIME_STRUCT_INIT(RimeContext, alternate);
        if (api->get_context(session, &alternate)) {
          candidates.emplace_back(prefix + text + unconsumed(alternate.composition, input));
          api->free_context(&alternate);
        }
      }
    }
    api->free_context(&context);
  }

  // An iterator without a composition cannot tell us what it consumed.
  if (candidates.empty() && (!prefix.empty() || !input.empty())) {
    candidates.push_back(prefix + input);
  }
  return candidates;
}

void decode(RimeApi* api, RimeSessionId session, const std::string& input) {
  // This bridge accepts printable ASCII pinyin. Keep braces and other literal
  // text intact rather than passing it through the schema's hotkey machinery.
  if (input.find_first_of("{}") != std::string::npos ||
      std::any_of(input.begin(), input.end(), [](unsigned char ch) { return ch < 32 || ch > 126; })) {
    print_candidates({input});
    return;
  }
  // A frame already contains the complete composition. For plain pinyin,
  // build one syllable graph instead of rebuilding it after every key.
  // Punctuation and hotkeys still need the commit handling below.
  if (!input.empty() && input.find_first_not_of("abcdefghijklmnopqrstuvwxyz") == std::string::npos &&
      RIME_API_AVAILABLE(api, set_input) && api->set_input(session, input.c_str())) {
    print_candidates(collect_candidates(api, session, max_candidates(), {}));
    return;
  }
  std::string prefix;
  for (char ch : input) {
    if (std::strchr(",.?!;:", ch)) {
      // In some schemas '.' pages the menu. Text punctuation must instead
      // commit the current selection and keep the original literal mark.
      api->commit_composition(session);
      append_commit(api, session, prefix);
      prefix.push_back(ch);
      continue;
    }
    if (!api->process_key(session, static_cast<unsigned char>(ch), 0)) {
      // No client is available here to accept an unhandled keystroke. Preserve
      // the entire literal input instead of returning a truncated candidate.
      print_candidates({input});
      return;
    }
    append_commit(api, session, prefix);
  }

  print_candidates(collect_candidates(api, session, max_candidates(), prefix));
}

int run_bridge(int argc, char** argv) {
  if (argc < 2) {
    std::cerr << "usage: best-input-rime-bridge <pinyin|--stdin|--stream> [schema_id]\n";
    return 64;
  }

  std::string input = argv[1];
  const bool stream = input == "--stream";
  if (input == "--stdin") {
    if (!std::getline(std::cin, input) || input.size() > 8192 ||
        input.find('\0') != std::string::npos) {
      std::cerr << "invalid bridge input\n";
      return 64;
    }
  }
  std::string schema_id = argc >= 3 ? argv[2] : env_or_empty("BEST_INPUT_METHOD_RIME_SCHEMA");
  if (schema_id.empty()) {
    schema_id = "luna_pinyin_simp";
  }
  fs::path shared_dir = find_shared_data_dir(argv[0]);
  fs::path user_dir = default_user_dir();
  if (shared_dir.empty() || !fs::is_directory(shared_dir)) {
    std::cerr << "Rime shared data dir not found. Set BEST_INPUT_METHOD_RIME_SHARED_DATA_DIR.\n";
    return 65;
  }
  fs::create_directories(user_dir);

  RimeApi* api = rime_get_api();
  if (!api) {
    std::cerr << "rime_get_api failed.\n";
    return 66;
  }

  RimeTraits traits;
  std::memset(&traits, 0, sizeof(traits));
  const std::string shared_dir_string = shared_dir.string();
  const std::string user_dir_string = user_dir.string();
  configure_traits(traits, shared_dir_string, user_dir_string);
  api->setup(&traits);
  api->initialize(&traits);

  const auto deployment = env_or_empty("BEST_INPUT_METHOD_RIME_DEPLOY");
  if (deployment == "1" || (deployment.empty() &&
      !fs::exists(user_dir / "build" / (schema_id + ".schema.yaml")))) {
    api->start_maintenance(True);
    api->join_maintenance_thread();
  }

  RimeSessionId session = api->create_session();
  if (!session) {
    api->finalize();
    std::cerr << "failed to create Rime session.\n";
    return 67;
  }

  if (!RIME_API_AVAILABLE(api, select_schema) || !api->select_schema(session, schema_id.c_str())) {
    api->destroy_session(session);
    api->finalize();
    std::cerr << "Rime schema unavailable. Check shared data and deploy the schema.\n";
    return 69;
  }
  if (RIME_API_AVAILABLE(api, set_option)) {
    api->set_option(session, "ascii_mode", False);
  }

  if (stream) {
    // Each request is a complete composition. Keep the dictionary mapped, never
    // carry partially processed keys or a commit over to another generation.
    while (std::getline(std::cin, input)) {
      if (input.size() > 8192 || input.find('\0') != std::string::npos) break;
      api->clear_composition(session);
      std::string discard;
      append_commit(api, session, discard);
      decode(api, session, input);
      if (!std::cout.flush()) break;
    }
  } else {
    decode(api, session, input);
  }

  api->destroy_session(session);
  api->finalize();
  return 0;
}

}  // namespace

int main(int argc, char** argv) {
  try {
    return run_bridge(argc, argv);
  } catch (const std::exception& error) {
    std::cerr << error.what() << "\n";
    return 1;
  }
}
