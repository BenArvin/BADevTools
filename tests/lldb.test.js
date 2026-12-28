import test from 'node:test';
import assert from 'node:assert/strict';
import '../docs/tools/codec/md5.js';
import '../docs/tools/codec/codecs.js';
import '../docs/tools/codec/lldb.js';

const op = globalThis.BADevTools.operations.lldb;
const dump = String.raw`{
  RetCode = 0; "app_code" = 0; "app_name" = PostMgr;
  body = { forwardid = 1; "is_end" = 1; lastid = 11;
    postlist = ( { attri = 8; content = {
      "at_message" = (); "rich_message" = "xxxxx";
      "sender_avatar_url" = "https://example.test/a=b;c,(d)";
      "sender_name" = "chen3\Ud83d\Ude04\Ud83d\Ude0d(\U0e41\U0e25\U0e30\U0e01\U0e32\U0e23\U0e43\U0e0a\U0e49\U0e07\U0e32\U0e19\U0e17\U0e31\U0e48\U0e27\U0e44\U0e1b)";
      time = 1796385504491606; vid = 1688855483586211;
    }; placeholder = ""; postid = 14534601343937900594; replyid = 0;
    "tag_ids" = (); topicid = 14534601343401029507;
  } ); };
}`;

test('Foundation dump keeps full IDs and handles nested objects, arrays and UTF-16 escapes', () => {
  const json = op.encode(dump);
  assert.match(json, /"postid": 14534601343937900594,/);
  assert.match(json, /"topicid": 14534601343401029507\n/);
  const data = JSON.parse(json), post = data.body.postlist[0];
  assert.equal(data.app_name, 'PostMgr'); assert.equal(data.RetCode, 0);
  assert.deepEqual(post.content.at_message, []); assert.deepEqual(post.tag_ids, []);
  assert.equal(post.placeholder, ''); assert.equal(post.content.time, 1796385504491606);
  assert.equal(post.content.sender_name, 'chen3😄😍(และการใช้งานทั่วไป)');
  assert.equal(post.content.sender_avatar_url, 'https://example.test/a=b;c,(d)');
  assert.equal(JSON.parse(op.alternatives.safeIds.encode(dump)).body.postlist[0].postid, '14534601343937900594');
});
test('Optional LLDB prefixes, array root, protected strings and safe integer boundaries', () => {
  const value = op.alternatives.safeIds.encode(String.raw`(lldb) po items
(__NSArrayI *) $0 = 0x1234 ("001", "a\";=b\\c\n", 9007199254740991, -9007199254740992, true, <null>, {}, (),)`);
  assert.deepEqual(JSON.parse(value), ['001', 'a";=b\\c\n', 9007199254740991, '-9007199254740992', true, null, {}, []]);
  assert.equal(op.encode('{ "__proto__" = x; }'), '{\n  "__proto__": "x"\n}');
});
test('Malformed descriptions fail at the source token instead of emitting partial JSON', () => {
  for (const [source, at] of [['{ a = 1 }', '}'], ['{a = (a b);}', 'b'], [String.raw`{a="\U0xx0";}`, '\\'], ['{} extra', 'extra'], ['{key=1;key=2;}', 'key=2']]) {
    assert.throws(() => op.encode(source), e => e instanceof SyntaxError && e.offset === source.indexOf(at));
  }
  for (const source of ['', '(1, 2', '{key="unfinished', '('.repeat(140) + ')'.repeat(140)]) assert.throws(() => op.encode(source), SyntaxError);
});
