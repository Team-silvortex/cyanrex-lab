use super::*;
use crate::services::work_groups::digest;
use serde_json::{json, Value};

#[derive(Serialize)]
struct Portable<'a> {
    format: &'a str,
    version: u8,
    revision: u64,
    filename: &'a str,
    language: &'a str,
    text: &'a str,
}

fn verify(copy: &TextCopy) -> Result<()> {
    let file = &copy.filename;
    let lang = &copy.language;
    if copy.format != "cyanrex.text-handoff"
        || copy.version != 1
        || !(1..=9_007_199_254_740_991).contains(&copy.revision)
        || file.encode_utf16().count() > 128
        || file == "."
        || file == ".."
        || file.contains(['/', '\\'])
        || lang.len() > 64
        || !lang.as_bytes().first().is_some_and(u8::is_ascii_lowercase)
        || !lang
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"_+.-".contains(&b))
        || copy.text.len() > 256 * 1024
        || !text_valid(&copy.text)
    {
        return Err(Error::Invalid);
    }
    label(file, 512)?;
    let bytes = serde_json::to_vec(&Portable {
        format: &copy.format,
        version: copy.version,
        revision: copy.revision,
        filename: file,
        language: lang,
        text: &copy.text,
    })
    .map_err(|_| Error::Invalid)?;
    if digest(&bytes) != copy.checksum {
        return Err(Error::Invalid);
    }
    Ok(())
}

impl Group {
    pub(super) fn deliver(&mut self, c: Context, by: Member, copy: TextCopy) -> Result<()> {
        verify(&copy)?;
        if self.offer.is_some()
            || self
                .archives
                .iter()
                .any(|a| a.copy.checksum == copy.checksum)
        {
            return Err(Error::Stale);
        }
        if self.archives.len() >= 32 {
            return Err(Error::Full);
        }
        self.archives.push(Archive {
            archive: c.operation,
            by,
            audience: c.audience,
            copy: Arc::new(copy),
            at: c.now,
        });
        Ok(())
    }
    fn visible(&self, m: &Member, a: &Archive, now: u64) -> bool {
        a.audience >= m.since
            || self.owner == m.term
            || self
                .offer
                .as_ref()
                .is_some_and(|o| o.target == m.term && o.expires > now)
    }
    pub(super) fn archive_list(&self, me: &Member, now: u64) -> Vec<Value> {
        self.archives.iter().filter(|a|self.visible(me,a,now)).map(|a|json!({
            "archive":a.archive,"by":a.by,"filename":a.copy.filename,"bytes":a.copy.text.len(),
            "revision":a.copy.revision,"at":a.at
        })).collect()
    }
    pub(in crate::services::work_groups) fn trial_for(
        &self,
        term: EventId,
        archive: EventId,
        now: u64,
    ) -> Option<EventId> {
        self.offer
            .as_ref()
            .filter(|o| {
                o.target == term
                    && o.expires > now
                    && !o.checks.iter().any(|c| c.archive == archive)
            })
            .map(|o| o.offer)
    }
    pub(in crate::services::work_groups) fn read(
        &self,
        actor: WorkKey,
        term: EventId,
        archive: EventId,
        now: u64,
    ) -> Result<Value> {
        let me = self.member(actor)?;
        if me.term != term {
            return Err(Error::Denied);
        }
        let item = self
            .archives
            .iter()
            .find(|a| a.archive == archive && self.visible(me, a, now))
            .ok_or(Error::Denied)?;
        Ok(json!({"group":self.group,"archive":archive,"term":term,"copy":&*item.copy}))
    }
}
